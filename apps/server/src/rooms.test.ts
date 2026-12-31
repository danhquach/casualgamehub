import {
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  roomCodeSchema,
  roomSchema,
  type Player,
  type Room,
} from '@hub/protocol';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { randomPlayer } from './random-player';
import { Rooms } from './rooms';
import type { SocketOptions } from './sockets';
import { fakeSocket, hello, open, startServer, type Client } from './test-server';

interface Visitor {
  client: Client;
  me: Player;
  token: string;
  /** Every version of a room this client was sent. */
  seen: Room[];
}

async function visit(url: string, token: string | null = null): Promise<Visitor> {
  const client = open(url);
  const seen: Room[] = [];
  client.on('room', (room) => seen.push(roomSchema.parse(room)));
  return { client, seen, ...(await hello(client, token)) };
}

async function create({ client }: Visitor): Promise<string> {
  const ack = await client.timeout(2000).emitWithAck('createRoom', {});
  if (!ack.ok) throw new Error(ack.error.code);
  return ack.data.code;
}

/** Gives "ok" or the error code. */
async function join({ client }: Pick<Visitor, 'client'>, code: string): Promise<string> {
  const ack = await client.timeout(2000).emitWithAck('joinRoom', { code });
  return ack.ok ? 'ok' : ack.error.code;
}

const leave = ({ client }: Visitor) => client.timeout(2000).emitWithAck('leaveRoom', {});
const ids = (room: Room | undefined) => room?.players.map((player) => player.playerId);

async function visitors<N extends number>(count: N, options: Partial<SocketOptions> = {}) {
  const { url } = await startServer(options);
  const all: Visitor[] = [];
  while (all.length < count) all.push(await visit(url));
  return { url, all };
}

test('creating a room gives a code and puts the player in it', async () => {
  const { all } = await visitors(1);
  const alice = all[0]!;
  const code = await create(alice);

  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  expect(roomCodeSchema.parse(code)).toBe(code);
  expect(alice.seen).toEqual([{ code, players: [{ ...alice.me, online: true }] }]);
});

test('codes have no characters that look alike', () => {
  expect(new Set(ROOM_CODE_ALPHABET).size).toBe(ROOM_CODE_ALPHABET.length);
  for (const pair of ['0O', '1I', '1L', 'IL', '2Z', '5S', '6G', '8B', 'UV']) {
    const used = [...pair].filter((character) => ROOM_CODE_ALPHABET.includes(character));
    expect(used.length, pair).toBeLessThan(2);
  }
});

test.each(['toUpperCase', 'toLowerCase'] as const)('joining works with the code %s', async (to) => {
  const { all } = await visitors(2);
  const [alice, bob] = all as [Visitor, Visitor];
  expect(await join(bob, (await create(alice))[to]())).toBe('ok');
  expect(ids(bob.seen.at(-1))).toEqual([alice.me.playerId, bob.me.playerId]);
});

test('everyone in the room sees joins and leaves; others see nothing', async () => {
  const { all } = await visitors(4);
  const [alice, bob, carol, outsider] = all as [Visitor, Visitor, Visitor, Visitor];
  const code = await create(alice);
  await join(bob, code);
  await join(carol, code);
  const [a, b, c] = [alice, bob, carol].map(({ me }) => me.playerId);
  await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([a, b, c]));

  await leave(bob);
  await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([a, c]));
  await leave(carol);
  await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([a]));

  expect(ids(bob.seen.at(-1))).toEqual([a, b, c]);
  expect(outsider.seen).toEqual([]);
});

test('a room never contains a token', async () => {
  const { all } = await visitors(2);
  const [alice, bob] = all as [Visitor, Visitor];
  await join(bob, await create(alice));
  const sent = JSON.stringify([alice.seen, bob.seen]);
  expect(sent).not.toContain(alice.token);
  expect(sent).not.toContain(bob.token);
});

test('joining another room leaves the first', async () => {
  const { all } = await visitors(3);
  const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
  const [first, second] = [await create(alice), await create(bob)];
  await join(carol, first);
  await join(carol, second);

  await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([alice.me.playerId]));
  expect(ids(carol.seen.at(-1))).toEqual([bob.me.playerId, carol.me.playerId]);
});

test('joining the same room again changes nothing', async () => {
  const { all } = await visitors(1);
  const alice = all[0]!;
  expect(await join(alice, await create(alice))).toBe('ok');
  expect(alice.seen).toHaveLength(1);
});

test('a player who takes over in a new tab is in the room once', async () => {
  const { url, all } = await visitors(2);
  const [alice, bob] = all as [Visitor, Visitor];
  const code = await create(alice);
  await join(bob, code);

  const newTab = await visit(url, bob.token);
  expect(await join(newTab, code)).toBe('ok');
  await vi.waitFor(() =>
    expect(ids(alice.seen.at(-1))).toEqual([alice.me.playerId, bob.me.playerId]),
  );
});

test('an unknown room is refused', async () => {
  const { all } = await visitors(1);
  expect(await join(all[0]!, 'BCDFGH')).toBe('room_not_found');
});

test('a full room is refused until someone leaves', async () => {
  const { all } = await visitors(MAX_ROOM_PLAYERS + 1);
  const code = await create(all[0]!);
  for (const visitor of all.slice(1, -1)) expect(await join(visitor, code)).toBe('ok');

  const last = all.at(-1)!;
  expect(await join(last, code)).toBe('room_full');
  expect(last.seen).toEqual([]);
  await leave(all[1]!);
  expect(await join(last, code)).toBe('ok');
});

test.each([
  ['empty', ''],
  ['too short', 'BCDFG'],
  ['too long', 'BCDFGHJ'],
  ['a character that is not used', 'BCDFG0'],
  ['a line break', 'BCDFGH\n'],
  ['an invisible character', 'BCDFG\u{200b}'],
  ['a look-alike from another alphabet', '\u{0412}CDFGH'],
  ['a letter that becomes S in upper case', 'BCDFG\u{017f}'],
  ['a property name', '__proto__'],
  ['HTML', '<b>x</b>'],
  ['not text', { toString: 'BCDFGH' }],
])('a code that is %s is invalid', async (_, code) => {
  const { all } = await visitors(1);
  expect(await join(all[0]!, code as string)).toBe('invalid_message');
});

test('rooms are only for players who said hello', async () => {
  const { url, all } = await visitors(1);
  const code = await create(all[0]!);
  const client = open(url);
  expect(await join({ client }, code)).toBe('no_player');
  expect(await client.emitWithAck('createRoom', {})).toMatchObject({ error: { code: 'no_player' } });
});

test('creating and joining rooms share a limit that is lower than for other messages', async () => {
  const { url, all } = await visitors(1, { roomLimit: { burst: 3, perSecond: 0 } });
  const alice = all[0]!;
  const code = await create(alice);
  // Wrong guesses count.
  expect(await join(alice, 'BCDFGH')).toBe('room_not_found');
  expect(await join(alice, 'BCDFGH')).toBe('room_not_found');
  expect(await join(alice, code)).toBe('rate_limited');
  await expect(create(alice)).rejects.toThrow('rate_limited');

  expect(await leave(alice)).toEqual({ ok: true, data: {} });
  expect(await join(await visit(url), code)).toBe('ok');
});

const rename = ({ client }: Visitor, name: string) =>
  client.timeout(2000).emitWithAck('rename', { name });
const names = (room: Room | undefined) => room?.players.map((player) => player.name);

describe('renaming', () => {
  test('everyone in the room sees the new name at once, in the same position', async () => {
    const { all } = await visitors(2);
    const [alice, bob] = all as [Visitor, Visitor];
    await join(bob, await create(alice));

    expect(await rename(alice, '  Alice\u{200b} ')).toEqual({
      ok: true,
      data: { me: { ...alice.me, name: 'Alice' } },
    });
    await vi.waitFor(() => expect(names(bob.seen.at(-1))).toEqual(['Alice', bob.me.name]));
    expect(alice.seen.at(-1)).toEqual(bob.seen.at(-1));
  });

  test('works outside a room and is kept when coming back', async () => {
    const { url, all } = await visitors(1);
    const alice = all[0]!;
    expect(await rename(alice, 'Alice')).toMatchObject({ ok: true });
    alice.client.disconnect();

    const back = await visit(url, alice.token);
    expect(back.me).toEqual({ ...alice.me, name: 'Alice' });
    await create(back);
    expect(names(back.seen.at(-1))).toEqual(['Alice']);
  });

  test('a duplicate gets a number, in that room only', async () => {
    const { all } = await visitors(3);
    const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
    for (const visitor of all) await rename(visitor, 'Sam');
    const code = await create(alice);
    await join(bob, code);
    await join(carol, code);
    expect(names(carol.seen.at(-1))).toEqual(['Sam', 'Sam 2', 'Sam 3']);

    // Saving the same name again keeps the number, and does not count the player's own.
    expect(await rename(bob, 'sam')).toMatchObject({ data: { me: { name: 'sam' } } });
    expect(names(bob.seen.at(-1))).toEqual(['Sam', 'sam 2', 'Sam 3']);

    await create(carol);
    expect(names(carol.seen.at(-1))).toEqual(['Sam']);
  });

  test.each([['J'], ['a'.repeat(21)], ['\u{202e}\u{200b}'], [''], [null], [{ length: 5 }]])(
    'the name %j is refused and changes nothing',
    async (name) => {
      const { all } = await visitors(1);
      const alice = all[0]!;
      await create(alice);
      expect(await rename(alice, name as string)).toMatchObject({
        error: { code: 'invalid_message' },
      });
      expect(alice.seen).toHaveLength(1);
    },
  );

  test('the room is not told when the name stays the same', async () => {
    const { all } = await visitors(1);
    const alice = all[0]!;
    await rename(alice, 'Alice');
    await create(alice);
    await rename(alice, 'Alice');
    await rename(alice, 'Alicia');
    expect(alice.seen.map(names)).toEqual([['Alice'], ['Alicia']]);
  });

  test('has its own limit', async () => {
    const { all } = await visitors(1, { renameLimit: { burst: 1, perSecond: 0 } });
    const alice = all[0]!;
    expect(await rename(alice, 'Alice')).toMatchObject({ ok: true });
    expect(await rename(alice, 'Alicia')).toMatchObject({ error: { code: 'rate_limited' } });
    await create(alice);
    expect(names(alice.seen.at(-1))).toEqual(['Alice']);
  });

  test('needs a player', async () => {
    const { url } = await startServer();
    expect(await open(url).emitWithAck('rename', { name: 'Sam' })).toMatchObject({
      error: { code: 'no_player' },
    });
  });
});

const online = (room: Room | undefined) => room?.players.map((player) => player.online);

describe('losing the connection', () => {
  test('keeps the place, shows the player as offline, and coming back restores it', async () => {
    const { url, all } = await visitors(3);
    const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
    for (const visitor of all) await rename(visitor, 'Sam');
    const code = await create(alice);
    await join(bob, code);
    await join(carol, code);

    bob.client.disconnect();
    await vi.waitFor(() => expect(online(alice.seen.at(-1))).toEqual([true, false, true]));
    expect(names(alice.seen.at(-1))).toEqual(['Sam', 'Sam 2', 'Sam 3']);

    const back = await visit(url, bob.token);
    expect(await join(back, code)).toBe('ok');
    expect(online(back.seen.at(-1))).toEqual([true, true, true]);
    expect(ids(back.seen.at(-1))).toEqual(all.map(({ me }) => me.playerId));
    expect(names(back.seen.at(-1))).toEqual(['Sam', 'Sam 2', 'Sam 3']);
    await vi.waitFor(() => expect(alice.seen.at(-1)).toEqual(back.seen.at(-1)));
  });

  test('a full room lets a player with a place back in, but nobody else', async () => {
    const { url, all } = await visitors(MAX_ROOM_PLAYERS + 1);
    const code = await create(all[0]!);
    for (const visitor of all.slice(1, -1)) await join(visitor, code);
    all[1]!.client.disconnect();
    await vi.waitFor(() => expect(online(all[0]!.seen.at(-1))).toContain(false));

    expect(await join(all.at(-1)!, code)).toBe('room_full');
    expect(await join(await visit(url, all[1]!.token), code)).toBe('ok');
  });

  test('going to another room gives up the place', async () => {
    const { url, all } = await visitors(2);
    const [alice, bob] = all as [Visitor, Visitor];
    await join(bob, await create(alice));
    bob.client.disconnect();

    await create(await visit(url, bob.token));
    await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([alice.me.playerId]));
  });

  test('a player can leave on a new connection without joining again', async () => {
    const { url, all } = await visitors(2);
    const [alice, bob] = all as [Visitor, Visitor];
    await join(bob, await create(alice));
    bob.client.disconnect();

    expect(await leave(await visit(url, bob.token))).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(ids(alice.seen.at(-1))).toEqual([alice.me.playerId]));
  });
});

describe('after a while', () => {
  const minutes = (count: number) => count * 60_000;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A room with this many players. */
  function setup(count = 1) {
    const rooms = new Rooms();
    const [first, ...rest] = Array.from({ length: count }, () => ({
      player: randomPlayer(),
      socket: fakeSocket(),
    }));
    const code = rooms.create(first!.socket, first!.player);
    for (const { socket, player } of rest) rooms.join(socket, player, code);
    return { rooms, code, visitors: [first!, ...rest] };
  }

  /** The player ids in the room, seen by someone who joins and leaves again. Null if it is gone. */
  function inside(rooms: Rooms, code: string): string[] | null {
    const socket = fakeSocket();
    const me = randomPlayer();
    let seen: Room | undefined;
    socket.on('room' as never, (room: Room) => {
      seen ??= room;
    });
    try {
      rooms.join(socket, me, code);
    } catch {
      return null;
    }
    rooms.leave(me);
    return ids(seen)!.filter((id) => id !== me.playerId);
  }

  test.each([
    ['leaves', 9.9, true],
    ['leaves', 10, false],
    ['loses the connection', 9.9, true],
    ['loses the connection', 10, false],
  ])('%s, %d minutes later the room exists: %s', (how, time, expected) => {
    const { rooms, code, visitors } = setup();
    const { socket, player } = visitors[0]!;
    if (how === 'leaves') rooms.leave(player);
    else socket.disconnect();
    vi.advanceTimersByTime(minutes(time));
    expect(inside(rooms, code) !== null).toBe(expected);
  });

  test('a room with someone online stays, and gives up the places of others after 10 minutes', () => {
    const { rooms, code, visitors } = setup(2);
    const [alice, bob] = visitors.map(({ player }) => player.playerId);
    visitors[1]!.socket.disconnect();
    vi.advanceTimersByTime(minutes(9.9));
    expect(inside(rooms, code)).toEqual([alice, bob]);
    vi.advanceTimersByTime(minutes(0.1));
    expect(inside(rooms, code)).toEqual([alice]);
    vi.advanceTimersByTime(minutes(60));
    expect(inside(rooms, code)).toEqual([alice]);
  });

  test('coming back starts the time again', () => {
    const { rooms, code, visitors } = setup();
    const { player } = visitors[0]!;
    let { socket } = visitors[0]!;
    for (let i = 0; i < 3; i++) {
      socket.disconnect();
      vi.advanceTimersByTime(minutes(9));
      socket = fakeSocket();
      rooms.join(socket, player, code);
      vi.advanceTimersByTime(minutes(9));
    }
    expect(inside(rooms, code)).toEqual([player.playerId]);
  });

  test('a player whose room was deleted can start another', () => {
    const { rooms, code, visitors } = setup();
    const { socket, player } = visitors[0]!;
    socket.disconnect();
    vi.advanceTimersByTime(minutes(10));
    const next = rooms.create(fakeSocket(), player);
    expect(inside(rooms, code)).toBeNull();
    expect(inside(rooms, next)).toEqual([player.playerId]);
  });

  test('an old connection closing late does not take the player offline', () => {
    const { rooms, code, visitors } = setup();
    const { socket, player } = visitors[0]!;
    rooms.join(fakeSocket(), player, code);
    socket.disconnect();
    vi.advanceTimersByTime(minutes(60));
    expect(inside(rooms, code)).toEqual([player.playerId]);
  });

  test('leaving and joining many times adds one listener and no timers', () => {
    const { rooms, code, visitors } = setup();
    const { socket, player } = visitors[0]!;
    for (let i = 0; i < 20; i++) {
      rooms.leave(player);
      rooms.join(socket, player, code);
    }
    expect(socket.listenerCount('disconnect')).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
