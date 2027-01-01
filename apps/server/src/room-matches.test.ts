import { randomUUID } from 'node:crypto';
import { game as counter, type State, type View } from '@hub/game-sdk/fixtures/counter';
import {
  roomSchema,
  serverMessages,
  type ChosenGame,
  type ClientData,
  type ClientMessage,
  type OpenRoom,
  type Player,
  type Room,
} from '@hub/protocol';
import type { Socket } from 'socket.io-client';
import { afterEach, expect, test, vi } from 'vitest';
import type { Game } from './match';
import { hello, open, startServer, type Client } from './test-server';

/** Matches in rooms, over real connections. */

const COUNTER: ChosenGame = { id: 'counter', config: { target: 20 } };

interface Visitor {
  client: Client;
  me: Player;
  token: string;
  room(): Room;
  /** Every view this client was sent. */
  views: { matchId: string; version: number; view: View }[];
  /** Gives "ok" or the error code. */
  send<M extends ClientMessage>(name: M, data: ClientData<M>): Promise<string>;
  /** Adds to the total of the match in the room. */
  add(add: number, actionId?: string): Promise<string>;
}

async function visit(url: string, token: string | null = null): Promise<Visitor> {
  const client = open(url);
  const rooms: Room[] = [];
  const views: Visitor['views'] = [];
  client.on('room', (room) => rooms.push(roomSchema.parse(room)));
  client.on('view', (view) => views.push(serverMessages.view.parse(view) as Visitor['views'][0]));
  const send: Visitor['send'] = async (name, data) => {
    const ack = await (client as Socket).timeout(2000).emitWithAck(name, data);
    return ack.ok ? 'ok' : ack.error.code;
  };
  const room = () => rooms.at(-1)!;
  return {
    client,
    room,
    views,
    send,
    add: (add, actionId = randomUUID()) =>
      send('action', { matchId: room().match!.matchId, actionId, payload: { add } }),
    ...(await hello(client, token)),
  };
}

/** A room with some players in it. The first is the host. */
async function roomOf<N extends number>(count: N, broken: Partial<typeof counter> = {}) {
  const { url } = await startServer({ games: [{ ...counter, ...broken } as Game] });
  const host = await visit(url);
  await host.send('createRoom', {});
  const { code } = host.room();
  const all = [host];
  while (all.length < count) {
    const visitor = await visit(url);
    await visitor.send('joinRoom', { code });
    all.push(visitor);
  }
  return { url, code, all };
}

async function matchOf(count: number, broken?: Partial<typeof counter>) {
  const room = await roomOf(count, broken);
  const host = room.all[0]!;
  expect(await host.send('chooseGame', { game: COUNTER })).toBe('ok');
  expect(await host.send('startMatch', {})).toBe('ok');
  return room;
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('the host chooses a game, and everyone sees it', async () => {
  const { all } = await roomOf(2);
  const [alice, bob] = all as [Visitor, Visitor];
  expect(await alice.send('chooseGame', { game: COUNTER })).toBe('ok');
  await vi.waitFor(() => expect(bob.room().game).toEqual(COUNTER));
  expect(await alice.send('chooseGame', { game: null })).toBe('ok');
  await vi.waitFor(() => expect(bob.room().game).toBeNull());
});

test('the list of rooms says when a match starts, and when a move ends it', async () => {
  const { url, all } = await roomOf(2);
  const [alice, bob] = all as [Visitor, Visitor];
  const visitor = await visit(url);
  let list: OpenRoom[] = [];
  visitor.client.on('openRooms', ({ rooms }) => (list = rooms));
  await visitor.send('watchRooms', { gameId: 'counter' });
  await alice.send('chooseGame', { game: COUNTER });
  await alice.send('startMatch', {});
  await vi.waitFor(() => expect(list).toMatchObject([{ players: 2, playing: true }]), 3000);
  for (let i = 0; i < 20 && alice.room().match?.status !== 'over'; i++) {
    await alice.add(3);
    await bob.add(3);
  }
  await vi.waitFor(() => expect(list).toMatchObject([{ players: 2, playing: false }]), 3000);
});

test('only the host chooses and starts', async () => {
  const { all } = await roomOf(2);
  const [alice, bob] = all as [Visitor, Visitor];
  expect(await bob.send('chooseGame', { game: COUNTER })).toBe('not_host');
  await alice.send('chooseGame', { game: COUNTER });
  expect(await bob.send('startMatch', {})).toBe('not_host');
});

test.each<[string, unknown]>([
  ['an unknown game', { id: 'nope', config: {} }],
  ['a game from Object.prototype', { id: 'constructor', config: {} }],
  ['a value that is not an option', { id: 'counter', config: { target: 11 } }],
  ['a missing setting', { id: 'counter', config: {} }],
  ['an extra setting', { id: 'counter', config: { target: 10, admin: 1 } }],
  ['a nested setting', { id: 'counter', config: { target: { valueOf: 10 } } }],
])('%s cannot be chosen', async (_, game) => {
  const { all } = await roomOf(1);
  const alice = all[0]!;
  expect(await alice.send('chooseGame', { game: game as ChosenGame })).toBe('invalid_message');
  expect(alice.room().game).toBeNull();
});

test('a __proto__ setting is dropped', async () => {
  const { all } = await roomOf(1);
  const game = JSON.parse('{"id":"counter","config":{"target":20,"__proto__":{"admin":1}}}');
  expect(await all[0]!.send('chooseGame', { game })).toBe('ok');
  expect(all[0]!.room().game).toEqual(COUNTER);
  expect(({} as { admin?: unknown }).admin).toBeUndefined();
});

test('a match needs a game and the right number of players who are online', async () => {
  const { all } = await roomOf(3);
  const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
  expect(await alice.send('startMatch', {})).toBe('no_match');
  await alice.send('chooseGame', { game: COUNTER });
  await carol.send('leaveRoom', {});
  bob.client.disconnect();
  await vi.waitFor(() => expect(alice.room().players[1]!.online).toBe(false));
  expect(await alice.send('startMatch', {})).toBe('player_count');

  const { all: crowd } = await roomOf(5);
  await crowd[0]!.send('chooseGame', { game: COUNTER });
  expect(await crowd[0]!.send('startMatch', {})).toBe('player_count');
});

test('players who only want to watch get no seat', async () => {
  const { url, code, all } = await roomOf(3);
  const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
  await alice.send('chooseGame', { game: COUNTER });
  await bob.send('setWatching', { watching: true });
  await vi.waitFor(() => expect(alice.room().players[1]!.watching).toBe(true));

  // Reconnecting keeps the choice.
  bob.client.disconnect();
  const back = await visit(url, bob.token);
  await back.send('joinRoom', { code });
  expect(back.room().players[1]).toMatchObject({ online: true, watching: true });

  await alice.send('startMatch', {});
  const seated = alice.room().match!.seats.map(({ player }) => player.playerId);
  expect(seated).toEqual([alice.me.playerId, carol.me.playerId]);
  await vi.waitFor(() => expect(back.views.at(-1)?.view.lucky).toBeNull());
  expect(await back.add(1)).toBe('not_seated');

  // During the match, it is about the next one.
  await carol.send('setWatching', { watching: true });
  await alice.add(1);
  expect(await carol.add(1)).toBe('ok');
  await carol.send('leaveRoom', {});
  expect(await alice.send('startMatch', {})).toBe('player_count');
});

test('during a match, the game cannot be changed or started again', async () => {
  const { all } = await matchOf(2);
  expect(await all[0]!.send('chooseGame', { game: null })).toBe('match_running');
  expect(await all[0]!.send('startMatch', {})).toBe('match_running');
});

test('every viewer gets every version, with only their own secret', async () => {
  const setup: typeof counter.setup = (...args) => ({
    ...counter.setup(...args),
    lucky: { 'seat-1': 1, 'seat-2': 2 },
  });
  const { url, code, all } = await matchOf(2, { setup });
  const [alice, bob] = all as [Visitor, Visitor];
  const carol = await visit(url);
  await carol.send('joinRoom', { code });
  expect(await carol.add(1)).toBe('not_seated');

  expect(await alice.add(3)).toBe('ok');
  expect(await bob.add(3)).toBe('ok');
  await vi.waitFor(() => {
    for (const { views } of [alice, bob, carol]) expect(views.at(-1)?.view.total).toBe(6);
  });
  expect(alice.views.map(({ view }) => view.lucky)).toEqual([1, 1, 1, 1]);
  expect(new Set(bob.views.map(({ view }) => view.lucky))).toEqual(new Set([2]));
  expect(new Set(carol.views.map(({ view }) => view.lucky))).toEqual(new Set([null]));
  const versions = bob.views.map(({ version }) => version);
  expect(versions).toEqual([...versions].sort((a, b) => a - b));
  // The whole message, not just the part the test reads.
  expect(JSON.stringify([carol.views, carol.room()])).not.toMatch(/"lucky":\d/);
});

test('actions sent at the same moment are handled one after the other', async () => {
  const { all } = await matchOf(2);
  const alice = all[0]!;
  const results = await Promise.all([alice.add(1), alice.add(1), alice.add(1)]);
  expect(results).toEqual(['ok', 'refused', 'refused']);
});

test('an action sent twice counts once', async () => {
  const { all } = await matchOf(2);
  const alice = all[0]!;
  const id = randomUUID();
  expect(await Promise.all([alice.add(1, id), alice.add(1, id)])).toEqual(['ok', 'ok']);
  await vi.waitFor(() => expect(alice.views).toHaveLength(2));
});

test('an action for another match is refused', async () => {
  const { all } = await matchOf(2);
  const action = { matchId: randomUUID(), actionId: randomUUID(), payload: { add: 1 } };
  expect(await all[0]!.send('action', action)).toBe('no_match');
});

test('coming back gives the seat and the current view', async () => {
  const onSeatStatus = vi.fn(counter.onSeatStatus);
  const { url, code, all } = await matchOf(2, { onSeatStatus });
  const [alice, bob] = all as [Visitor, Visitor];
  await alice.add(1);
  await vi.waitFor(() => expect(bob.views).toHaveLength(2));
  bob.client.disconnect();
  await vi.waitFor(() => expect(alice.room().match!.seats[1]!.status).toBe('offline'));

  const back = await visit(url, bob.token);
  expect(await back.send('joinRoom', { code })).toBe('ok');
  await vi.waitFor(() => expect(back.views).toHaveLength(1));
  expect(back.views[0]!.view).toEqual(bob.views.at(-1)!.view);
  expect(onSeatStatus.mock.calls.map((call) => call[3])).toEqual(['offline', 'online']);
  expect(await back.add(1)).toBe('ok');
});

test('a new name shows in the match, and stays after its player left', async () => {
  const { all } = await matchOf(3);
  const [alice, bob] = all as [Visitor, Visitor];
  await bob.send('rename', { name: 'Bo' });
  await vi.waitFor(() => expect(alice.room().match!.seats[1]!.player.name).toBe('Bo'));
  await bob.send('leaveRoom', {});
  await vi.waitFor(() =>
    expect(alice.room().match!.seats[1]).toMatchObject({ status: 'left', player: { name: 'Bo' } }),
  );
});

test('a removed player is out of the match', async () => {
  const { all } = await matchOf(2);
  const [alice, bob] = all as [Visitor, Visitor];
  await alice.send('kickPlayer', { playerId: bob.me.playerId });
  await vi.waitFor(() =>
    expect(alice.room().match).toMatchObject({ status: 'over', winners: ['seat-1'] }),
  );
});

test('after the match, the host starts the next one or changes the game', async () => {
  const { all } = await matchOf(2);
  const [alice, bob] = all as [Visitor, Visitor];
  const first = alice.room().match!.matchId;
  for (let i = 0; i < 20 && alice.room().match!.status === 'playing'; i++) {
    await (i % 2 ? bob : alice).add(3);
  }
  await vi.waitFor(() => expect(bob.room().match!.status).toBe('over'));
  expect(alice.room().players).toHaveLength(2);

  expect(await alice.send('startMatch', {})).toBe('ok');
  await vi.waitFor(() => expect(bob.room().match!.status).toBe('playing'));
  expect(bob.room().match!.matchId).not.toBe(first);
  await alice.send('kickPlayer', { playerId: bob.me.playerId });
  expect(await alice.send('chooseGame', { game: COUNTER })).toBe('ok');
  await vi.waitFor(() => expect(alice.room().match).toBeNull());
});

test('an exception ends that match only', async () => {
  const applyAction: typeof counter.applyAction = (ctx, state: State, seat, action) => {
    if (action.add === 3) throw new Error('broken game');
    return counter.applyAction(ctx, state, seat, action);
  };
  const { url, all } = await matchOf(2, { applyAction });
  const [alice, bob] = all as [Visitor, Visitor];
  const carol = await visit(url);
  const dave = await visit(url);
  await carol.send('createRoom', {});
  await dave.send('joinRoom', { code: carol.room().code });
  await carol.send('chooseGame', { game: COUNTER });
  await carol.send('startMatch', {});

  expect(await alice.add(3)).toBe('internal');
  await vi.waitFor(() => expect(bob.room().match!.status).toBe('failed'));
  expect(await carol.add(1)).toBe('ok');
  expect(await alice.send('startMatch', {})).toBe('ok');
  expect(await alice.add(1)).toBe('ok');
});

test('after the match, an action sends nothing to the room', async () => {
  const { all } = await matchOf(3);
  const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
  await bob.send('leaveRoom', {});
  await carol.send('leaveRoom', {});
  await vi.waitFor(() => expect(alice.room().match!.status).toBe('over'));
  const last = alice.room();
  expect(await alice.add(1)).toBe('no_match');
  expect(alice.room()).toBe(last);
});

test.each(['a deadline', 'a player who goes offline'])(
  'a view that cannot be sent after %s ends only the match',
  async (cause) => {
    const late = cause === 'a deadline';
    const { all } = await matchOf(2, {
      viewFor: (state) => (state.total < 0 ? { big: 1n } : { total: state.total }) as never,
      onSeatStatus: (_ctx, state) => ({ ...state, total: -1 }),
      onDeadline: (_ctx, state) => ({ ...state, total: -1, turnNumber: 2 }),
      deadline: ({ turnNumber }) =>
        late && turnNumber === 1 ? { id: 'soon', at: Date.now() + 20 } : null,
    });
    if (!late) all[1]!.client.disconnect();
    await vi.waitFor(() => expect(all[0]!.room().match!.status).toBe('failed'));
    expect(await all[0]!.send('ping', {})).toBe('ok');
  },
);

test('a deadline reaches everyone in the room', async () => {
  const deadline: typeof counter.deadline = ({ turnNumber }) =>
    turnNumber === 1 ? { id: 'soon', at: Date.now() } : null;
  const { all } = await matchOf(2, { deadline });
  for (const { views } of all) {
    await vi.waitFor(() => expect(views.at(-1)?.view.turn).toBe('seat-2'));
  }
});

test('choosing, starting and watching share a limit, because everyone gets the room each time', async () => {
  const games = [counter as Game];
  const { url } = await startServer({ games, setupLimit: { burst: 3, perSecond: 0 } });
  const alice = await visit(url);
  await alice.send('createRoom', {});
  expect(await alice.send('chooseGame', { game: COUNTER })).toBe('ok');
  expect(await alice.send('setWatching', { watching: true })).toBe('ok');
  expect(await alice.send('startMatch', {})).toBe('player_count');
  expect(await alice.send('setWatching', { watching: false })).toBe('rate_limited');
  expect(await alice.send('chooseGame', { game: null })).toBe('rate_limited');
  expect(await alice.send('startMatch', {})).toBe('rate_limited');
  expect(alice.room()).toMatchObject({ game: COUNTER, players: [{ watching: true }] });
});
