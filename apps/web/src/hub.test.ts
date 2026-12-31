import { EventEmitter } from 'node:events';
import type { Ack, ClientMessage, Player, Room } from '@hub/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connectToHub, type HubState } from './hub';

const me: Player = {
  playerId: '00000000-0000-4000-8000-000000000001',
  name: 'Brave Otter',
  color: 'teal',
  avatar: 'otter',
};
const room = (code: string): Room => ({
  code,
  hostId: me.playerId,
  players: [{ ...me, online: true }],
  game: null,
  match: null,
});

interface Request {
  name: ClientMessage;
  data: unknown;
  answer: (ack: unknown) => void;
}

/** Stands in for the Socket.IO client. Tests play the server by hand. */
class FakeSocket extends EventEmitter {
  connected = false;
  requests: Request[] = [];
  io = { engine: { close: vi.fn(() => this.drop()) } };

  timeout() {
    return {
      emitWithAck: (name: ClientMessage, data: unknown) =>
        new Promise<unknown>((answer, reject) => {
          this.requests.push({ name, data, answer });
          this.once('disconnect', () => reject(new Error('disconnected')));
        }),
    };
  }

  connect() {
    this.connected = true;
    this.emit('connect');
  }

  drop() {
    if (!this.connected) return;
    this.connected = false;
    this.emit('disconnect');
  }

  disconnect = () => this.drop();
}

let socket: FakeSocket;
vi.mock('socket.io-client', () => ({ io: () => socket }));

beforeEach(() => {
  socket = new FakeSocket();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Answers the oldest request, which must have this name. */
async function answer(name: ClientMessage, ack: Ack<never> | { ok: true; data: unknown }) {
  const request = socket.requests.shift();
  expect(request?.name).toBe(name);
  request!.answer(ack);
  await settle();
}

const ok = (data: unknown = {}) => ({ ok: true as const, data });
const error = (code: 'room_not_found' | 'rate_limited' | 'not_host') => ({
  ok: false as const,
  error: { code, message: '' },
});
const sayHello = () => answer('hello', ok({ token: 'A'.repeat(22), me }));

async function start() {
  const states: HubState[] = [];
  const hub = connectToHub((state) => states.push(state));
  socket.connect();
  await sayHello();
  return { hub, last: () => states.at(-1) };
}

test('after a lost connection, keeps showing the room and joins it again', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  socket.emit('room', room('BCDFGH'));
  await answer('joinRoom', ok());
  socket.drop();
  expect(last()).toEqual({ status: 'reconnecting', me, room: room('BCDFGH'), problem: null });
  socket.emit('connect_error');
  expect(last()).toMatchObject({ status: 'reconnecting' });

  socket.connect();
  await sayHello();
  expect(last()).toEqual({ status: 'online', me, room: room('BCDFGH'), problem: null });
  expect(socket.requests).toMatchObject([{ name: 'joinRoom', data: { code: 'BCDFGH' } }]);
});

test('without a first connection, keeps connecting', () => {
  const states: HubState[] = [];
  connectToHub((state) => states.push(state));
  socket.emit('connect_error');
  expect(states).toEqual([{ status: 'connecting' }]);
});

test('with a server of the same version, goes on', async () => {
  const { last } = await start();
  socket.emit('version', { version: 'dev' });
  expect(last()).toMatchObject({ status: 'online' });
});

test('with a server of another version, asks for a refresh and stops', async () => {
  const states: HubState[] = [];
  const hub = connectToHub((state) => states.push(state));
  socket.connect();
  socket.emit('version', { version: 'newer' });
  await settle();
  expect(states.at(-1)).toEqual({ status: 'outdated' });
  expect(socket.connected).toBe(false);
  expect(localStorage.getItem('hub.token')).toBeNull();
  expect(await hub.createRoom()).toBeNull();
});

test('sends nothing while reconnecting', async () => {
  const { hub } = await start();
  socket.drop();
  expect(await hub.rename('Sam')).toBe(false);
  expect(await hub.createRoom()).toBeNull();
  hub.goTo('BCDFGH');
  hub.goTo(null);
  expect(socket.requests).toEqual([]);
});

test('a room left while reconnecting is left once connected', async () => {
  const { hub } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  socket.drop();
  hub.goTo(null);

  socket.connect();
  await sayHello();
  await answer('leaveRoom', ok());
  expect(socket.requests).toEqual([]);

  // Only once.
  socket.drop();
  socket.connect();
  await sayHello();
  expect(socket.requests).toEqual([]);
});

test('going elsewhere while reconnecting clears the old problem', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', error('room_not_found'));
  socket.drop();
  hub.goTo('GHJKMN');
  expect(last()).toEqual({ status: 'reconnecting', me, room: null, problem: null });
});

test('an answer to an earlier leave does not hide a later one that got lost', async () => {
  const { hub } = await start();
  hub.goTo('BCDFGH');
  hub.goTo('GHJKMN');
  hub.goTo(null);
  await answer('joinRoom', ok());
  await answer('leaveRoom', ok());
  socket.drop();
  socket.requests = [];

  socket.connect();
  await sayHello();
  expect(socket.requests.map(({ name }) => name)).toEqual(['leaveRoom']);
});

test('when the connection is lost before leaving is confirmed, leaves again', async () => {
  const { hub } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  hub.goTo('GHJKMN');
  socket.drop();
  socket.requests = [];

  socket.connect();
  await sayHello();
  expect(socket.requests.map(({ name }) => name)).toEqual(['leaveRoom', 'joinRoom']);
});

test('after losing the player to another tab, taking them back joins the room again', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  socket.emit('replaced', {});
  expect(last()).toEqual({ status: 'replaced' });

  hub.reconnect();
  await sayHello();
  expect(socket.requests).toMatchObject([{ name: 'joinRoom', data: { code: 'BCDFGH' } }]);
});

test('going to the room again tries again only after a problem', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', error('rate_limited'));
  expect(last()).toMatchObject({ problem: 'rate_limited' });

  hub.goTo('BCDFGH');
  expect(last()).toMatchObject({ problem: null });
  await answer('joinRoom', ok());
  hub.goTo('BCDFGH');
  expect(socket.requests).toEqual([]);
});

test('a created room is joined already', async () => {
  const { hub, last } = await start();
  const created = hub.createRoom();
  expect(await hub.createRoom()).toBeNull(); // A double click.
  socket.emit('room', room('BCDFGH'));
  await answer('createRoom', ok({ code: 'BCDFGH' }));

  expect(await created).toBe('BCDFGH');
  hub.goTo('BCDFGH');
  expect(socket.requests).toEqual([]);
  expect(last()).toMatchObject({ room: room('BCDFGH'), problem: null });
});

test('a late answer to creating a room does not pull the player into it', async () => {
  const { hub } = await start();
  const created = hub.createRoom();
  hub.goTo('GHJKMN');
  hub.goTo(null);
  await answer('createRoom', ok({ code: 'BCDFGH' }));

  expect(await created).toBeNull();
  expect(socket.requests.map(({ name }) => name)).toEqual(['joinRoom', 'leaveRoom']);
});

test('a late problem with a room the player left is not shown', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  hub.goTo(null);
  await answer('joinRoom', error('room_not_found'));
  expect(last()).toMatchObject({ problem: null });
});

test('starts over when leaving a room fails', async () => {
  const { hub } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  hub.goTo(null);
  await answer('leaveRoom', error('rate_limited'));
  expect(socket.io.engine.close).toHaveBeenCalledOnce();
});

test('a new name is shown once the server has accepted it', async () => {
  const { hub, last } = await start();
  const renamed = hub.rename('Sam');
  expect(last()).toMatchObject({ me });
  await answer('rename', ok({ me: { ...me, name: 'Sam' } }));
  expect(await renamed).toBe(true);
  expect(last()).toMatchObject({ me: { ...me, name: 'Sam' } });

  const refused = hub.rename('Alex');
  await answer('rename', error('rate_limited'));
  expect(await refused).toBe(false);
  expect(last()).toMatchObject({ me: { ...me, name: 'Sam' } });
});

test('removing a player says whether it worked', async () => {
  const { hub } = await start();
  const removed = hub.kick('some-id');
  expect(socket.requests).toMatchObject([{ data: { playerId: 'some-id' } }]);
  await answer('kickPlayer', ok());
  expect(await removed).toBe(true);

  const refused = hub.kick('some-id');
  await answer('kickPlayer', error('not_host'));
  expect(await refused).toBe(false);
});

test('a kicked player sees why, unless they already went elsewhere', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  socket.emit('room', room('BCDFGH'));
  socket.emit('kicked', { code: 'GHJKMN' });
  expect(last()).toMatchObject({ room: room('BCDFGH'), problem: null });
  socket.emit('kicked', { code: 'BCDFGH' });
  expect(last()).toMatchObject({ room: null, problem: 'kicked' });
});

test('a room message that does not fit the schema is ignored', async () => {
  const { last } = await start();
  const before = last();
  socket.emit('room', { ...room('BCDFGH'), players: [{ ...me, online: true, token: 'x' }] });
  expect(last()).toBe(before);
});
