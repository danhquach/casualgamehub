import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { games } from '@hub/registry';
import type { ClientData, ClientMessage, ClientReply, Player, Room } from '@hub/protocol';
import { io, type Socket } from 'socket.io-client';
import type { Metrics } from '../src/sockets';
import { bots } from '../src/test-bots';

/**
 * `pnpm --filter @hub/server load [seconds]`: 50 rooms with 4 players each play all games. Then
 * rooms come and go, to see that they leave nothing behind. Fails if a limit below is missed.
 */

const ROOMS = 50;
const PLAYERS = 4;
const SECONDS = Number(process.argv[2] ?? 60);
/** About as fast as a player in the fastest game. */
const MOVE_EVERY_MS = 1000;
const ROUNDS = 120;

const MAX_P99_MS = 100;
/** From the middle of the rounds to the end: 3000 rooms with 4 players. */
const MAX_GROWTH_MB = 0.5;

interface Usage extends Metrics {
  heapUsed: number;
  rss: number;
  cpuMs: number;
  /** Not deleted yet, also without players. */
  roomsLeft: number;
}

const server = fork(new URL('server.ts', import.meta.url), {
  execArgv: ['--import', 'tsx', '--expose-gc'],
});
const [{ port }] = (await once(server, 'message')) as [AddressInfo];

async function usage(): Promise<Usage> {
  server.send('usage');
  const [now] = (await once(server, 'message')) as [Usage];
  return now;
}

/** From sending an action to the answer. */
const answers: number[] = [];
let moves = 0;
/** From the change on the server to the view at a player. */
const deliveries: number[] = [];

class Visitor {
  private socket!: Socket;
  private token: string | null = null;
  me!: Player;
  room: Room | null = null;
  view: { matchId: string; view: unknown } | null = null;

  async connect(): Promise<void> {
    this.socket = io(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      extraHeaders: { origin: 'http://localhost' },
      forceNew: true,
      reconnection: false,
    });
    this.socket.on('room', (room: Room) => (this.room = room));
    this.socket.on('view', (view: { matchId: string; now: number; view: unknown }) => {
      this.view = view;
      deliveries.push(Date.now() - view.now);
    });
    const { token, me } = await this.send('hello', { token: this.token });
    this.token = token;
    this.me = me;
  }

  disconnect(): void {
    this.socket.disconnect();
    this.room = null;
    this.view = null;
  }

  async send<M extends ClientMessage>(name: M, data: ClientData<M>): Promise<ClientReply<M>> {
    const answer = (await this.socket.timeout(10_000).emitWithAck(name, data)) as
      | { ok: true; data: ClientReply<M> }
      | { ok: false; error: { code: string } };
    if (!answer.ok) throw new Error(`${name}: ${answer.error.code}`);
    return answer.data;
  }

  /** Makes a move if there is one. */
  async play(): Promise<void> {
    const match = this.room?.match;
    const seat = match?.seats.find(({ player }) => player.playerId === this.me.playerId);
    if (match?.status !== 'playing' || !seat || this.view?.matchId !== match.matchId) return;
    const payload = bots[this.room!.game!.id]!(this.view.view as never, seat.id, Date.now());
    if (!payload) return;
    const start = performance.now();
    try {
      await this.send('action', { matchId: match.matchId, actionId: randomUUID(), payload });
      moves++;
    } catch (error) {
      // Another player was faster.
      if (!/refused|no_match/.test(String(error))) throw error;
    }
    answers.push(performance.now() - start);
  }
}

/** The players in groups, one for each room. The first of each group is the host. */
const groups = Array.from({ length: ROOMS }, () =>
  Array.from({ length: PLAYERS }, () => new Visitor()),
);
const everyone = groups.flat();

async function openRoom(group: Visitor[], index: number): Promise<void> {
  const [host, ...others] = group;
  const { code } = await host!.send('createRoom', {});
  for (const other of others) await other.send('joinRoom', { code });
  const { id, maxPlayers, settings } = games[index % games.length]!;
  for (const watcher of group.slice(maxPlayers)) {
    await watcher.send('setWatching', { watching: true });
  }
  const config = Object.fromEntries(
    Object.entries(settings).map(([key, setting]) => [key, setting.default]),
  );
  await host!.send('chooseGame', { game: { id, config } });
  await host!.send('startMatch', {});
}

const megabytes = (bytes: number) => (bytes / 1024 ** 2).toFixed(1);

/** The 99th percentile, after printing it with others. */
function summary(name: string, times: number[]): number {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)]!;
  const [p50, p95, p99, max] = [0.5, 0.95, 0.99, 1].map(at) as [number, number, number, number];
  const text = `p50 ${p50.toFixed(1)}, p95 ${p95.toFixed(1)}, p99 ${p99.toFixed(1)}`;
  console.log(`${name}: ${text}, max ${max.toFixed(1)} ms (${times.length})`);
  return p99;
}

const empty = await usage();
await Promise.all(everyone.map((visitor) => visitor.connect()));
await Promise.all(groups.map(openRoom));

moves = answers.length = deliveries.length = 0;
const before = await usage();
let matches = ROOMS;
const end = performance.now() + SECONDS * 1000;
await Promise.all(
  groups.flatMap((group) =>
    group.map(async (visitor) => {
      await sleep(Math.random() * MOVE_EVERY_MS);
      while (performance.now() < end) {
        const isHost = visitor === group[0];
        if (isHost && visitor.room!.match!.status !== 'playing') {
          matches++;
          await visitor.send('startMatch', {});
        }
        await visitor.play();
        await sleep(MOVE_EVERY_MS);
      }
    }),
  ),
);
const after = await usage();
console.log(`${after.rooms} rooms, ${after.players} players, ${SECONDS} s`);
console.log(`${matches} matches, ${moves} moves`);
const played = after.rooms === ROOMS && moves >= (ROOMS * SECONDS) / 2;
const p99 = Math.max(
  summary('Answer to an action', answers),
  summary('View to a player', deliveries),
);
const cpu = (after.cpuMs - before.cpuMs) / (SECONDS * 10);
console.log(`Processor: ${cpu.toFixed(1)}% of one core`);
console.log(
  `Memory: ${megabytes(empty.heapUsed)} MB heap when empty, ${megabytes(after.heapUsed)} MB now, ` +
    `${megabytes(after.rss)} MB for the whole process`,
);

console.log(`Then ${ROUNDS} times, all rooms are left and made again.`);
const heaps: number[] = [];
let rooms = 0;
for (let round = 0; round < ROUNDS; round++) {
  // Half of the rooms are left, in the others everyone goes offline.
  await Promise.all(
    groups.flatMap((group, i) =>
      group.map(async (visitor) => {
        if (i % 2 === 0) return void (await visitor.send('leaveRoom', {}));
        visitor.disconnect();
        await visitor.connect();
      }),
    ),
  );
  // Longer than the server keeps a room without players.
  await sleep(800);
  const now = await usage();
  heaps.push(now.heapUsed);
  rooms = Math.max(rooms, now.roomsLeft);
  await Promise.all(groups.map(openRoom));
}
// Node fills its caches in the first rounds.
const [early, late] = [ROUNDS / 2, ROUNDS].map((end) => Math.min(...heaps.slice(end - 5, end)));
const growth = (late! - early!) / 1024 ** 2;
const some = heaps.filter((_, round) => round % 10 === 9).map(megabytes);
console.log(`Heap without rooms, every 10 rounds: ${some.join(' ')} MB`);
console.log(`Growth: ${growth.toFixed(2)} MB. Rooms that were left: ${rooms}`);

const { errors } = await usage();
for (const visitor of everyone) visitor.disconnect();
server.kill();

const passed =
  played &&
  p99 <= MAX_P99_MS && growth <= MAX_GROWTH_MB && rooms === 0 && Object.keys(errors).length === 0;
console.log(passed ? 'PASSED' : `FAILED ${JSON.stringify({ played, p99, growth, rooms, errors })}`);
process.exitCode = passed ? 0 : 1;
