import { randomUUID } from 'node:crypto';
import type { SeatId } from '@hub/game-sdk';
import {
  clientMessages,
  errorSchema,
  serverMessages,
  type ClientData,
  type ClientMessage,
  type Room,
} from '@hub/protocol';
import { games } from '@hub/registry/server';
import type { Socket } from 'socket.io-client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Log } from './log';
import type { Game } from './match';
import { bots } from './test-bots';
import { disconnected, hello, open, startServer, type Client } from './test-server';

/**
 * Attacks on the real games over real connections, and what each connection is sent, down to the
 * text of every packet.
 */

const NO_LIMIT = { burst: 1e6, perSecond: 1e6 };

let logs: string[];
/** All but the normal events of a match. */
const problems = () => logs.filter((line) => !line.includes('"level":"info"'));
beforeEach(() => {
  logs = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(' ')));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

interface Visitor {
  client: Client;
  token: string;
  /** The text of every packet, from the first one on. */
  received: string[];
  room(): Room;
  /** The last one. */
  view(): { version: number; view: unknown };
  seat(): SeatId | 'spectator';
  /** Gives "ok" or the error code. */
  send<M extends ClientMessage>(name: M, data: ClientData<M>): Promise<string>;
  act(payload: unknown, actionId?: string): Promise<string>;
}

async function visit(url: string, oldToken: string | null = null): Promise<Visitor> {
  const client = open(url);
  const received: string[] = [];
  client.io.engine.on('data', (data) => received.push(String(data)));
  const rooms: Room[] = [];
  const views: { version: number; view: unknown }[] = [];
  client.on('room', (room) => rooms.push(room));
  client.on('view', (view) => views.push(view));
  const { token, me } = await hello(client, oldToken);

  const room = () => rooms.at(-1)!;
  const send: Visitor['send'] = async (name, data) => {
    const ack = await (client as Socket).timeout(5000).emitWithAck(name, data);
    return ack.ok ? 'ok' : ack.error.code;
  };
  return {
    client,
    token,
    received,
    room,
    view: () => views.at(-1)!,
    seat: () =>
      room().match!.seats.find(({ player }) => player.playerId === me.playerId)?.id ?? 'spectator',
    send,
    act: (payload, actionId = randomUUID()) =>
      send('action', { matchId: room().match!.matchId, actionId, payload }),
  };
}

/** A match of this game with the fewest players, and one who watches. */
async function matchOf(game: Game) {
  const { url } = await startServer({
    games: [game],
    log: new Log((line) => logs.push(line)),
    messageLimit: NO_LIMIT,
    packetLimit: NO_LIMIT,
  });
  const { id, minPlayers, settings } = game.manifest;
  const host = await visit(url);
  await host.send('createRoom', {});
  const all = [host];
  while (all.length <= minPlayers) {
    const visitor = await visit(url);
    await visitor.send('joinRoom', { code: host.room().code });
    all.push(visitor);
  }
  const spectator = all.at(-1)!;
  await spectator.send('setWatching', { watching: true });
  const config = Object.fromEntries(
    Object.entries(settings).map(([key, setting]) => [key, setting.default]),
  );
  expect(await host.send('chooseGame', { game: { id, config } })).toBe('ok');
  expect(await host.send('startMatch', {})).toBe('ok');
  await vi.waitFor(() => expect(all.every(({ view }) => view())).toBe(true));
  return { url, all, players: all.slice(0, -1), spectator };
}

interface SeaBattleView {
  phase: string;
  boards: Record<string, { ships: { sunk: boolean }[] }>;
}
interface WordSpiesView {
  phase: string;
  players: { seat: string; role: string }[];
  cards: { revealed: boolean; kind: string | null }[];
}
interface PokerView {
  phase: string;
  handNumber: number;
  turn: string | null;
  players: { seat: string; folded: boolean; cards: unknown }[];
}

/** Whether a view shows what this viewer may not know. Does not trust the game for it. */
const showsSecret: Readonly<Record<string, (view: never, viewer: string) => boolean>> = {
  'sea-battle': ({ phase, boards }: SeaBattleView, viewer) =>
    phase !== 'over' &&
    Object.entries(boards).some(
      ([seat, { ships }]) => seat !== viewer && ships.some(({ sunk }) => !sunk),
    ),
  'word-spies': ({ phase, players, cards }: WordSpiesView, viewer) =>
    phase !== 'over' &&
    players.find(({ seat }) => seat === viewer)?.role !== 'spymaster' &&
    cards.some(({ revealed, kind }) => !revealed && kind !== null),
  poker: ({ phase, players }: PokerView, viewer) =>
    players.some(
      ({ seat, folded, cards }) =>
        seat !== viewer && cards !== null && (phase === 'playing' || folded),
    ),
  // Has no secrets: gems are only drawn when they fall.
  'match3-battle': () => false,
};

/** Nothing in an answer but what the protocol describes, and only simple text for a refusal. */
function checkAnswer({ ok, data, error, ...more }: Record<string, unknown>): void {
  expect(more).toEqual({});
  if (ok) {
    const replies = Object.values(clientMessages).map(({ reply }) => reply);
    expect(replies.some((reply) => reply.safeParse(data).success)).toBe(true);
  } else {
    expect(errorSchema.parse(error).message).toMatch(/^[\w ,.']{1,100}$/);
  }
}

const byName = games.map((game) => [game.manifest.id, game] as const);
const pokerGame = games.find(({ manifest }) => manifest.id === 'poker')!;

test('every game has a bot and a check for its secrets', () => {
  const ids = byName.map(([id]) => id);
  expect(Object.keys(bots)).toEqual(ids);
  expect(Object.keys(showsSecret)).toEqual(ids);
});

/** Moves that nobody can make at the start of a match. */
const refused: Record<string, object> = {
  'sea-battle': { type: 'shoot', cell: 0 },
  'word-spies': { type: 'start' },
  poker: { type: 'check' },
  'match3-battle': { type: 'swap', from: 0, to: 63 },
};

test.each(byName)('the raw traffic of %s has no secrets', async (id, game) => {
  /** What the game lets each viewer see, for every version. */
  const allowed = new Map<string, string[]>();
  const { url, all, players } = await matchOf({
    ...game,
    viewFor(state, viewer) {
      const view = game.viewFor(state, viewer);
      allowed.set(viewer, [...(allowed.get(viewer) ?? []), JSON.stringify(view)]);
      return view;
    },
  });

  // The reason of a refusal must have no secrets either.
  for (const player of players) expect(await player.act(refused[id]!)).toBe('refused');

  // Long enough for the second hand in poker, which comes after a break.
  const until = Date.now() + 6000;
  let moves = 0;
  const enough = id === 'match3-battle' ? 6 : 40;
  const isPlaying = () => players[0]!.room().match!.status === 'playing';
  while (moves < enough && isPlaying() && Date.now() < until) {
    const results = await Promise.all(
      players.map((player) => {
        const action = bots[id]!(player.view().view as never, player.seat(), Date.now());
        return action && player.act(action);
      }),
    );
    const count = results.filter((result) => result === 'ok').length;
    moves += count;
    if (count === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(moves).toBeGreaterThan(0);
  // One of them comes back on a new connection.
  const replaced = players[1]!;
  const back = await visit(url, replaced.token);
  await back.send('joinRoom', { code: replaced.room().code });
  const now = [...all.filter((visitor) => visitor !== replaced), back];
  // The last views can come after the answer to a request.
  await vi.waitFor(() => {
    for (const { view } of now) expect(view().version).toBe(allowed.get('spectator')!.length);
  });

  expect(logs.length).toBeGreaterThan(0);
  for (const { token } of all) expect(logs.join('\n')).not.toContain(token);

  const seen: unknown[] = [];
  for (const { received, seat, token } of [...all, back]) {
    for (const packet of received) {
      // Socket.IO puts numbers before the JSON: the type, and the id of the request it answers.
      const [, type, json] = /^(\d)\d*(.*)$/s.exec(packet)!;
      if (type === '3') {
        checkAnswer((JSON.parse(json!) as [Record<string, unknown>])[0]);
        continue;
      }
      if (type !== '2') continue;
      const [name, data, ...more] = JSON.parse(json!) as [keyof typeof serverMessages, unknown];
      expect(more).toEqual([]);
      // The schemas are strict, so there is nothing in it that the protocol does not describe.
      expect(serverMessages[name].parse(data)).toEqual(data);
      if (name !== 'view') continue;
      const { version, view } = data as { version: number; view: unknown };
      seen.push(view);
      expect(JSON.stringify(view)).toBe(allowed.get(seat())![version - 1]);
      expect(showsSecret[id]!(view as never, seat())).toBe(false);
    }

    const text = received.join('\n');
    // The own token comes once, in the answer to "hello".
    expect(text.split(token)).toHaveLength(2);
    for (const other of all) {
      if (other.token !== token) expect(text).not.toContain(other.token);
    }
    // Keys that only the state on the server has.
    expect(text).not.toMatch(/"(deck|fleet|rng|seed)":/);
  }
  expect(seen.length).toBeGreaterThan(moves);
  if (id === 'poker') {
    const hands = seen as PokerView[];
    expect(hands.some(({ players }) => players.some(({ folded }) => folded))).toBe(true);
    expect(hands.some(({ handNumber }) => handNumber === 2)).toBe(true);
  }
  expect(problems()).toEqual([]);
});

const MALFORMED: unknown[] = [
  null,
  0,
  '',
  'fold',
  [],
  [{ type: 'fold' }],
  {},
  { type: null },
  { type: 'constructor' },
  { type: '__proto__' },
  { type: ['start'] },
  { type: { toString: 'start' } },
  { type: 'fold', seat: 'seat-1' },
  { type: 'shoot', cell: 1, seat: 'seat-2' },
  { type: 'shoot', cell: 1e308 },
  { type: 'shoot', cell: '1' },
  { type: 'shoot', cell: -1 },
  { type: 'place', fleet: Array(300).fill({ cell: 0, vertical: false }) },
  { type: 'clue', word: '<img src=x onerror=alert(1)>', number: 1 },
  { type: 'clue', word: 'a\u{202e}b', number: 1 },
  { type: 'clue', word: 'a'.repeat(10_000), number: 1 },
  { type: 'raise', to: 0.5 },
  { type: 'raise', to: Number.MAX_SAFE_INTEGER },
  { type: 'swap', from: 0, to: 64 },
  JSON.parse('{"type":"swap","from":0,"to":1,"__proto__":{"admin":true}}'),
  JSON.parse('{"constructor":{"prototype":{"admin":true}}}'),
];

test.each(byName)('malformed actions do nothing in %s', async (_, game) => {
  const { players, spectator } = await matchOf(game);
  const player = players[0]!;
  const { version } = player.view();
  for (const payload of MALFORMED) {
    expect(await player.act(payload)).toBe('invalid_message');
    expect(await spectator.act(payload)).toBe('not_seated');
  }
  // Only by hand: the client library cannot send this one itself.
  const { matchId } = player.room().match!;
  const nested = '['.repeat(7000) + ']'.repeat(7000);
  const data = `{"matchId":"${matchId}","actionId":"${randomUUID()}","payload":${nested}}`;
  player.client.io.engine.write(`2["action",${data}]`);
  await vi.waitFor(() => expect(player.received.at(-1)).toContain('["rejected",'));
  expect(await player.send('ping', {})).toBe('ok');

  expect(({} as { admin?: unknown }).admin).toBeUndefined();
  expect(player.view().version).toBe(version);
  expect(player.room().match!.status).toBe('playing');
  expect(problems()).toEqual([]);
});

test('an action counts for the seat of the connection, whatever it says', async () => {
  const { players, spectator } = await matchOf(pokerGame);
  const { turn } = players[0]!.view().view as PokerView;
  const mover = players.find(({ seat }) => seat() === turn)!;
  const other = players.find((player) => player !== mover)!;
  const { version } = mover.view();
  const payload = { type: 'fold' };

  expect(await other.act(payload)).toBe('refused');
  expect(await spectator.act(payload)).toBe('not_seated');
  const action = { matchId: mover.room().match!.matchId, actionId: randomUUID(), payload };
  for (const claim of [{ seat: turn }, { playerId: turn }, { token: mover.token }]) {
    expect(await other.send('action', { ...action, ...claim })).toBe('invalid_message');
    expect(await other.act({ ...payload, ...claim })).toBe('invalid_message');
  }
  expect(mover.view().version).toBe(version);
});

test('a replayed action does nothing, and its id does not block another player', async () => {
  const { players } = await matchOf(pokerGame);
  const { turn } = players[0]!.view().view as PokerView;
  const mover = players.find(({ seat }) => seat() === turn)!;
  const other = players.find((player) => player !== mover)!;
  const actionId = randomUUID();
  const { version } = mover.view();

  expect(await mover.act({ type: 'call' }, actionId)).toBe('ok');
  expect(await mover.act({ type: 'call' }, actionId)).toBe('ok');
  expect(await mover.act({ type: 'call' })).toBe('refused');
  await vi.waitFor(() => expect(mover.view().version).toBe(version + 1));
  expect(await other.act({ type: 'check' }, actionId)).toBe('ok');
  await vi.waitFor(() => expect(mover.view().version).toBe(version + 2));
});

test('a connection can try only one token, and almost right is wrong', async () => {
  const { url } = await startServer();
  const alice = open(url);
  const { token, me } = await hello(alice, null);

  const guesser = open(url);
  const first = await hello(guesser, 'A'.repeat(token.length));
  expect(first.me.playerId).not.toBe(me.playerId);
  expect(await hello(guesser, token)).toEqual(first);

  const otherCase = token.replace(/[a-z]/gi, (letter) =>
    letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase(),
  );
  for (const wrong of [`${token} `, `${token}=`, token.slice(1), otherCase, '__proto__']) {
    expect((await hello(open(url), wrong)).me.playerId).not.toBe(me.playerId);
  }
  expect(alice.connected).toBe(true);
});

test('joining twice on one connection leaves no extra socket behind', async () => {
  const { url, io } = await startServer();
  const bob = open(url);
  await hello(bob, null);
  // Both ask for a socket before the server has made the first one. Later on, Socket.IO refuses.
  io.use((_, next) => void setTimeout(next, 50));
  const alice = open(url);
  const closed = disconnected(alice);
  alice.io.on('open', () => alice.io.engine.write('0'));
  await closed;
  await vi.waitFor(() => expect(io.of('/').sockets.size).toBe(1));
  expect(bob.connected).toBe(true);
});

test.each(Object.entries(clientMessages))('%s refuses unknown keys', (_, { data }) => {
  const { error } = data.safeParse({ admin: true });
  expect(error?.issues).toContainEqual(expect.objectContaining({ code: 'unrecognized_keys' }));
});
