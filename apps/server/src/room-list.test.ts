import { defaultConfig } from '@hub/game-sdk';
import type { OpenRoom } from '@hub/protocol';
import { games } from '@hub/registry/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RoomList } from './room-list';
import { Rooms } from './rooms';
import { randomPlayer } from './random-player';
import type { HubSocket } from './sockets';
import { fakeSocket, hello, open, startServer } from './test-server';

const choose = (id: string) => {
  const { manifest } = games.find((game) => game.manifest.id === id)!;
  return { id, config: defaultConfig(manifest) };
};
const poker = choose('poker');
const seaBattle = choose('sea-battle');

/** Every list this connection was sent. */
function listsOf(socket: HubSocket): OpenRoom[][] {
  const lists: OpenRoom[][] = [];
  // A fake socket hears its own events.
  (socket as unknown as NodeJS.EventEmitter).on('openRooms', ({ rooms }) => lists.push(rooms));
  return lists;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const rooms = new Rooms(undefined, undefined, undefined, games);
  /** Each host is on another network, unless the test says so. */
  let hosts = 0;
  const create = (game = poker, address = `198.51.100.${hosts++}`) => {
    const [socket, player] = [fakeSocket(address), randomPlayer()];
    return { socket, player, code: rooms.create(socket, player, game) };
  };
  const visitor = fakeSocket();
  const lists = listsOf(visitor);
  const latest = () => (vi.advanceTimersByTime(1000), lists.at(-1)!);
  return { rooms, create, visitor, lists, latest };
}

test('shows the rooms of one game with the host and the number of players', () => {
  const { rooms, create, visitor, lists, latest } = setup();
  const room = create();
  create(seaBattle);
  rooms.watchRooms(visitor, 'poker');
  const { code, player, socket } = room;
  const seen = { code, host: player.name, players: 1, playing: false, locked: false };
  expect(lists).toEqual([[seen]]);

  const guest = [fakeSocket(), randomPlayer()] as const;
  rooms.join(...guest, code);
  expect(latest()).toMatchObject([{ players: 2, playing: false }]);
  rooms.startMatch(player);
  expect(latest()).toMatchObject([{ players: 2, playing: true }]);
  rooms.leave(guest[1]);
  expect(latest()).toMatchObject([{ players: 1, playing: false }]);
  rooms.update({ ...player, name: 'New name' });
  expect(latest()).toMatchObject([{ host: 'New name' }]);

  rooms.chooseGame(player, seaBattle);
  expect(latest()).toEqual([]);
  rooms.chooseGame(player, poker);
  expect(latest()).toHaveLength(1);
  // Nobody is online.
  socket.disconnect();
  expect(latest()).toEqual([]);
});

test('full rooms are not listed, and the ones that wait come first, then the newest', () => {
  const { rooms, create, visitor, latest } = setup();
  const [first, second, third] = [create(), create(), create()];
  rooms.watchRooms(visitor, 'poker');
  rooms.join(fakeSocket(), randomPlayer(), third.code);
  rooms.startMatch(third.player);
  const codes = () => latest().map(({ code }) => code);
  expect(codes()).toEqual([second.code, first.code, third.code]);
  for (let i = 0; i < 15; i++) rooms.join(fakeSocket(`192.0.2.${i}`), randomPlayer(), first.code);
  expect(codes()).toEqual([second.code, third.code]);
});

test('a list has 50 rooms at most', () => {
  const { rooms, create, visitor, lists } = setup();
  const all = Array.from({ length: 51 }, () => create().code);
  rooms.watchRooms(visitor, 'poker');
  expect(lists[0]!.map(({ code }) => code)).toEqual(all.slice(1).reverse());
});

test('hosts from one network cannot fill the list', () => {
  const { rooms, create, visitor, lists } = setup();
  const first = create();
  for (let i = 0; i < 60; i++) create(poker, '2001:db8:1:' + i);
  rooms.watchRooms(visitor, 'poker');
  expect(lists[0]).toHaveLength(11);
  expect(lists[0]!.at(-1)!.code).toBe(first.code);
});

test('who comes between two changes that cancel each other out is told, too', () => {
  const { rooms, create, visitor, lists, latest } = setup();
  const early = fakeSocket();
  rooms.watchRooms(early, 'poker');
  const { player } = create();
  rooms.watchRooms(visitor, 'poker');
  expect(lists).toMatchObject([[{ host: player.name }]]);
  rooms.leave(player);
  expect(latest()).toEqual([]);
  rooms.watchRooms(early, null);
  rooms.watchRooms(visitor, null);

  // The same when nobody has looked for a while.
  const again = create();
  rooms.watchRooms(visitor, 'poker');
  expect(lists.at(-1)).toHaveLength(1);
  rooms.leave(again.player);
  expect(latest()).toEqual([]);
});

test('many changes are sent together, and none if the list stays the same', () => {
  const { rooms, create, visitor, lists } = setup();
  const { player } = create();
  rooms.watchRooms(visitor, 'poker');
  for (let i = 0; i < 20; i++) rooms.update({ ...player, name: `Name ${i}` });
  expect(lists).toHaveLength(1);
  vi.advanceTimersByTime(1000);
  expect(lists).toHaveLength(2);
  rooms.setWatching(player, true);
  create(seaBattle);
  vi.advanceTimersByTime(5000);
  expect(lists).toHaveLength(2);
});

test('nothing is sent after looking away or disconnecting', () => {
  const list = new RoomList(() => [
    { code: String(Date.now()), host: 'x', players: 1, playing: false, locked: false },
  ]);
  const [one, other] = [fakeSocket(), fakeSocket()];
  const [seen, others] = [listsOf(one), listsOf(other)];
  for (let i = 0; i < 20; i++) list.watch(one, 'poker');
  expect((one as unknown as NodeJS.EventEmitter).listenerCount('disconnect')).toBe(1);
  list.watch(other, 'poker');
  list.watch(one, null);
  other.disconnect();
  list.changed();
  vi.advanceTimersByTime(5000);
  expect([seen.length, others.length]).toEqual([20, 1]);
});

test('over a real connection, only a known game can be watched, and only after hello', async () => {
  vi.useRealTimers();
  const { url } = await startServer({ games });
  const client = open(url);
  const lists: unknown[] = [];
  client.on('openRooms', (list) => lists.push(list));
  const watch = async (gameId: unknown) => {
    const ack = await client.timeout(2000).emitWithAck('watchRooms', { gameId } as { gameId: string });
    return ack.ok ? 'ok' : ack.error.code;
  };
  expect(await watch('poker')).toBe('no_player');
  const { me, token } = await hello(client, null);
  for (const id of ['nope', 'constructor', '__proto__', 'x'.repeat(51), 7, {}, ['poker']]) {
    expect(await watch(id)).toBe('invalid_message');
  }
  expect(lists).toEqual([]);
  expect(await watch('poker')).toBe('ok');
  expect(lists).toEqual([{ gameId: 'poker', rooms: [] }]);

  // Who creates a room cannot choose a game or setting that does not exist.
  for (const game of [{ id: 'nope', config: {} }, { id: 'poker', config: { chips: 7 } }, 'poker']) {
    const ack = await client.timeout(2000).emitWithAck('createRoom', { game } as never);
    expect(ack).toMatchObject({ error: { code: 'invalid_message' } });
  }
  const ack = await client.timeout(2000).emitWithAck('createRoom', { game: poker });
  expect(ack.ok).toBe(true);
  await vi.waitFor(() => expect(lists).toHaveLength(2), 3000);
  expect(JSON.stringify(lists)).toContain(me.name);
  // Nothing that identifies a player.
  expect(JSON.stringify(lists)).not.toContain(me.playerId);
  expect(JSON.stringify(lists)).not.toContain(token);
  // Asking over and over is limited.
  let answer = 'ok';
  for (let i = 0; i < 15 && answer === 'ok'; i++) answer = await watch('poker');
  expect(answer).toBe('rate_limited');
  // Looking away and setting up a match still work.
  expect(await watch(null)).toBe('ok');
  const chosen = await client.timeout(2000).emitWithAck('chooseGame', { game: seaBattle });
  expect(chosen.ok).toBe(true);
});
