import { EventEmitter } from 'node:events';
import type { Ack, ClientMessage, ErrorCode, Player, Room } from '@hub/protocol';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { connectToHub, type HubState } from './hub';
import { report } from './report';

const me: Player = {
  playerId: '00000000-0000-4000-8000-000000000001',
  name: 'Brave Otter',
  color: 'teal',
  avatar: 'otter',
};
const room = (code: string): Room => ({
  code,
  hostId: me.playerId,
  locked: false,
  players: [{ ...me, online: true, watching: false, bot: false }],
  game: null,
  match: null,
});

const poker = { id: 'poker', config: { time: 30 } };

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
const error = (code: ErrorCode, message = '') => ({ ok: false as const, error: { code, message } });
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
  expect(last()).toEqual({ status: 'reconnecting', me, room: room('BCDFGH'), view: null, openRooms: null, problem: null, closesAt: null });
  socket.emit('connect_error');
  expect(last()).toMatchObject({ status: 'reconnecting' });

  socket.connect();
  await sayHello();
  expect(last()).toEqual({ status: 'online', me, room: room('BCDFGH'), view: null, openRooms: null, problem: null, closesAt: null });
  expect(socket.requests).toMatchObject([{ name: 'joinRoom', data: { code: 'BCDFGH' } }]);
});

test('errors from while it is offline are reported after joining again', async () => {
  const { hub } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  socket.drop();
  report(new Error('broken page'));
  expect(socket.requests).toEqual([]);

  socket.connect();
  await sayHello();
  expect(socket.requests).toMatchObject([
    { name: 'joinRoom' },
    { name: 'reportError', data: { error: expect.stringContaining('broken page') } },
  ]);
});

test('knows when the server stops, until it is connected to another one', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(5_000_000);
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', ok());
  socket.emit('room', room('BCDFGH'));
  for (const data of [null, {}, { msLeft: -1 }, { msLeft: '5' }]) socket.emit('closing', data);
  expect(last()).toMatchObject({ closesAt: null });
  socket.emit('closing', { msLeft: 60_000 });
  expect(last()).toMatchObject({ room: { code: 'BCDFGH' }, closesAt: 5_060_000 });

  // The same server again. It says so right after the version.
  socket.drop();
  socket.connect();
  socket.emit('version', { version: 'dev' });
  socket.emit('closing', { msLeft: 30_000 });
  await sayHello();
  expect(last()).toMatchObject({ status: 'online', closesAt: 5_030_000 });
  await answer('joinRoom', ok());

  socket.drop();
  socket.connect();
  socket.emit('version', { version: 'dev' });
  await sayHello();
  expect(last()).toMatchObject({ status: 'online', closesAt: null });

  socket.drop();
  socket.connect();
  socket.emit('version', { version: 'newer' });
  expect(last()).toEqual({ status: 'outdated', lostRoom: true });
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
  expect(states.at(-1)).toEqual({ status: 'outdated', lostRoom: false });
  expect(socket.connected).toBe(false);
  expect(localStorage.getItem('hub.token')).toBeNull();
  expect(await hub.createRoom(poker)).toBeNull();
});

test('sends nothing while reconnecting', async () => {
  const { hub } = await start();
  socket.drop();
  expect(await hub.rename('Sam')).toBe(false);
  expect(await hub.createRoom(poker)).toBeNull();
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
  expect(last()).toEqual({ status: 'reconnecting', me, room: null, view: null, openRooms: null, problem: null, closesAt: null });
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

test('a password is sent once, and never kept', async () => {
  const { hub, last } = await start();
  expect(await hub.enterPassword('x')).toBe('internal');
  hub.goTo('BCDFGH');
  await answer('joinRoom', error('password_needed'));
  expect(last()).toMatchObject({ problem: 'password_needed' });

  const wrong = hub.enterPassword('wrong');
  expect(socket.requests[0]!.data).toEqual({ code: 'BCDFGH', password: 'wrong' });
  await answer('joinRoom', error('wrong_password'));
  expect(await wrong).toBe('wrong_password');
  // The page goes on asking.
  expect(last()).toMatchObject({ problem: 'password_needed' });

  const right = hub.enterPassword('right');
  await answer('joinRoom', ok());
  expect(await right).toBeNull();
  expect(last()).toMatchObject({ problem: null });

  socket.drop();
  socket.connect();
  await sayHello();
  expect(socket.requests.map(({ data }) => data)).toEqual([{ code: 'BCDFGH' }]);
});

test('a new connection does not stop a player who types the password', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', error('password_needed'));
  const reconnect = async () => {
    socket.drop();
    socket.connect();
    await sayHello();
    expect(last()).toMatchObject({ status: 'online', problem: 'password_needed' });
  };
  await reconnect();
  await answer('joinRoom', error('password_needed'));
  expect(last()).toMatchObject({ problem: 'password_needed' });
  // The host has removed the password meanwhile.
  await reconnect();
  await answer('joinRoom', ok());
  expect(last()).toMatchObject({ problem: null });
});

test('a room that is gone is not asked for its password again', async () => {
  const { hub, last } = await start();
  hub.goTo('BCDFGH');
  await answer('joinRoom', error('password_needed'));
  const gone = hub.enterPassword('x');
  await answer('joinRoom', error('room_not_found'));
  await gone;
  expect(last()).toMatchObject({ problem: 'room_not_found' });

  hub.goTo('BCDFGH');
  await answer('joinRoom', error('password_needed'));
  const late = hub.enterPassword('x');
  hub.goTo(null);
  socket.requests.find(({ name }) => name === 'joinRoom')!.answer(error('room_full'));
  await late;
  expect(last()).toMatchObject({ problem: null });
});

test('a created room is joined already', async () => {
  const { hub, last } = await start();
  const created = hub.createRoom(poker);
  expect(await hub.createRoom(poker)).toBeNull(); // A double click.
  socket.emit('room', room('BCDFGH'));
  await answer('createRoom', ok({ code: 'BCDFGH' }));

  expect(await created).toBe('BCDFGH');
  hub.goTo('BCDFGH');
  expect(socket.requests).toEqual([]);
  expect(last()).toMatchObject({ room: room('BCDFGH'), problem: null });
});

test('the rooms of a game are asked for again on a new connection, and never mixed up', async () => {
  const { hub, last } = await start();
  const rooms = [{ code: 'BCDFGH', host: 'Calm Fox', players: 1, playing: false, locked: true }];
  hub.watchRooms('poker');
  hub.watchRooms('poker');
  await answer('watchRooms', ok());
  expect(socket.requests).toEqual([]);
  socket.emit('openRooms', { gameId: 'poker', rooms });
  expect(last()).toMatchObject({ openRooms: rooms });
  socket.emit('openRooms', { gameId: 'poker', rooms: [{ ...rooms[0], token: 'x' }] });
  socket.emit('openRooms', { gameId: 'sea-battle', rooms: [] });
  expect(last()).toMatchObject({ openRooms: rooms });

  socket.drop();
  socket.connect();
  await sayHello();
  expect(socket.requests).toMatchObject([{ name: 'watchRooms', data: { gameId: 'poker' } }]);
  await answer('watchRooms', ok());
  hub.watchRooms(null);
  expect(last()).toMatchObject({ openRooms: null });
  await answer('watchRooms', ok());
  socket.emit('openRooms', { gameId: 'poker', rooms });
  expect(last()).toMatchObject({ openRooms: null });
});

test('asks again for the rooms after a moment when the server refused', async () => {
  const { hub } = await start();
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  hub.watchRooms('poker');
  await answer('watchRooms', error('rate_limited'));
  vi.advanceTimersByTime(2000);
  await answer('watchRooms', ok());
  vi.advanceTimersByTime(5000);
  vi.useRealTimers();
  expect(socket.requests).toEqual([]);
});

test('a problem with creating a room stays on the page of that game', async () => {
  const { hub, last } = await start();
  hub.watchRooms('poker');
  await answer('watchRooms', ok());
  const created = hub.createRoom(poker);
  expect(socket.requests).toMatchObject([{ data: { game: poker } }]);
  await answer('createRoom', error('rate_limited'));
  expect(await created).toBeNull();
  expect(last()).toMatchObject({ problem: 'rate_limited' });
  hub.watchRooms('sea-battle');
  expect(last()).toMatchObject({ problem: null });
});

test('a late answer to creating a room does not pull the player into it', async () => {
  const { hub } = await start();
  const created = hub.createRoom(poker);
  hub.goTo('GHJKMN');
  hub.goTo(null);
  await answer('createRoom', ok({ code: 'BCDFGH' }));

  expect(await created).toBeNull();
  expect(socket.requests.map(({ name }) => name)).toEqual(['joinRoom', 'leaveRoom']);
});

test('a player who goes to another page while the room is made is not pulled into it', async () => {
  const { hub, last } = await start();
  hub.watchRooms('poker');
  await answer('watchRooms', ok());
  const created = hub.createRoom(poker);
  hub.watchRooms('sea-battle');
  await answer('createRoom', ok({ code: 'BCDFGH' }));
  expect(await created).toBeNull();
  // The server must not keep them in it.
  expect(socket.requests.map(({ name }) => name)).toEqual(['leaveRoom', 'watchRooms']);
  expect(last()).toMatchObject({ problem: null });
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
  socket.emit('room', { ...room('BCDFGH'), players: [{ ...me, online: true, watching: false, bot: false, token: 'x' }] });
  expect(last()).toBe(before);
});

describe('in a match', () => {
  const MATCH = '00000000-0000-4000-8000-000000000009';
  const NEXT_MATCH = '00000000-0000-4000-8000-000000000010';
  const view = (version: number, matchId = MATCH) => ({
    matchId,
    version,
    now: 5_000_000,
    view: { version },
  });

  async function play() {
    const started = await start();
    started.hub.goTo('BCDFGH');
    await answer('joinRoom', ok());
    const match = { matchId: MATCH, seats: [], status: 'playing', winners: [] };
    socket.emit('room', { ...room('BCDFGH'), match });
    const shown = () => {
      const state = started.last()!;
      return 'view' in state ? state.view?.view : undefined;
    };
    return { ...started, shown };
  }

  test('an older view does not replace a newer one, but a new match does', async () => {
    const { shown } = await play();
    socket.emit('view', view(3));
    socket.emit('view', view(2));
    expect(shown()).toEqual({ version: 3 });
    socket.emit('view', view(1, NEXT_MATCH));
    expect(shown()).toEqual({ version: 1 });
  });

  test.each([null, {}, { ...view(4), matchId: 'x' }, { ...view(4), version: '4' }])(
    'a view that is not valid is ignored: %j',
    async (data) => {
      const { shown } = await play();
      socket.emit('view', view(3));
      socket.emit('view', data);
      expect(shown()).toEqual({ version: 3 });
    },
  );

  test('the view stays while reconnecting and goes when the player leaves', async () => {
    const { hub, shown } = await play();
    socket.emit('view', view(3));
    socket.drop();
    expect(shown()).toEqual({ version: 3 });
    hub.goTo(null);
    expect(shown()).toBeUndefined();
  });

  test('knows the time of the server', async () => {
    const { hub } = await play();
    socket.emit('view', view(1));
    expect(Math.abs(hub.now() - 5_000_000)).toBeLessThan(1000);
  });

  test('every action has its own id and goes to the match in the room', async () => {
    const { hub } = await play();
    void hub.act({ add: 1 });
    void hub.act({ add: 1 });
    const sent = socket.requests.map(({ name, data }) => ({ name, ...(data as object) }));
    const expected = { name: 'action', matchId: MATCH, payload: { add: 1 } };
    expect(sent).toMatchObject([expected, expected]);
    expect(new Set(sent.map((each) => (each as { actionId?: string }).actionId)).size).toBe(2);
  });

  test('gives the reason of the game for a refused action, and its own for anything else', async () => {
    const { hub } = await play();
    const refused = hub.act({});
    await answer('action', error('refused', 'It is not your turn.'));
    expect(await refused).toEqual({ ok: false, reason: 'It is not your turn.' });

    const invalid = hub.act({});
    await answer('action', error('invalid_message', 'Message data is not valid'));
    expect(await invalid).toEqual({ ok: false, reason: 'That did not work. Try again.' });

    const strange = hub.act({});
    await answer('action', { ok: false, error: { code: 'refused', message: { a: 1 } } } as never);
    expect(await strange).toEqual({ ok: false, reason: 'That did not work. Try again.' });

    const accepted = hub.act({});
    await answer('action', ok());
    expect(await accepted).toEqual({ ok: true });
  });

  test('sends no action while reconnecting', async () => {
    const { hub } = await play();
    socket.drop();
    expect(await hub.act({})).toMatchObject({ ok: false });
    expect(socket.requests).toEqual([]);
  });
});

test('says whether the server accepted what the host or player chose', async () => {
  const { hub } = await start();
  const requests = [
    ['setPassword', () => hub.setPassword('secret')],
    ['chooseGame', () => hub.chooseGame(null)],
    ['startMatch', () => hub.startMatch()],
    ['setWatching', () => hub.setWatching(true)],
  ] as const;
  for (const [name, send] of requests) {
    const refused = send();
    await answer(name, error('not_host'));
    expect(await refused).toBe(false);
    const accepted = send();
    await answer(name, ok());
    expect(await accepted).toBe(true);
  }
});
