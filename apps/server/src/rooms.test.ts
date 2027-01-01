import { defaultConfig } from '@hub/game-sdk';
import {
  MAX_PASSWORD_LENGTH,
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  roomCodeSchema,
  roomPasswordSchema,
  roomSchema,
  type OpenRoom,
  type Player,
  type Room,
} from '@hub/protocol';
import { games } from '@hub/registry/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Identities } from './identities';
import { Log } from './log';
import { hashPassword } from './password';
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
  const players = [{ ...alice.me, online: true, watching: false, bot: false }];
  const rest = { locked: false, game: null, match: null };
  const room = { code, hostId: alice.me.playerId, players, ...rest };
  expect(alice.seen).toEqual([room]);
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

describe('passwords', () => {
  const PASSWORD = 'Très secret <b>1</b>';
  const enter = async ({ client }: Visitor, code: string, password?: unknown) => {
    const data = { code, password } as { code: string; password?: string };
    const ack = await client.timeout(2000).emitWithAck('joinRoom', data);
    return ack.ok ? 'ok' : ack.error.code;
  };
  const set = async ({ client }: Visitor, password: unknown) => {
    const data = { password } as { password: string | null };
    const ack = await client.timeout(2000).emitWithAck('setPassword', data);
    return ack.ok ? 'ok' : ack.error.code;
  };
  async function locked(count: number, options: Partial<SocketOptions> = {}) {
    const { url, all } = await visitors(count, options);
    const ack = await all[0]!.client.emitWithAck('createRoom', { password: PASSWORD });
    if (!ack.ok) throw new Error(ack.error.code);
    return { url, all, code: ack.data.code };
  }

  test('who is new has to know it', async () => {
    const { all, code } = await locked(2);
    const [alice, bob] = all as [Visitor, Visitor];
    expect(alice.seen.at(-1)).toMatchObject({ locked: true });
    expect(await enter(bob, code)).toBe('password_needed');
    for (const wrong of ['x', PASSWORD.toLowerCase(), PASSWORD.slice(1), '__proto__']) {
      expect(await enter(bob, code, wrong)).toBe('wrong_password');
    }
    expect(bob.seen).toEqual([]);
    expect(alice.seen).toHaveLength(1);
    // Spaces around it, invisible characters and another way to write an accent do not matter.
    const same = `\u{200b} ${PASSWORD.normalize('NFD')}\u{202e} `;
    expect(await enter(bob, code, same)).toBe('ok');
  });

  test('a typed one of any length works, also when it gets longer', async () => {
    const { all, code } = await locked(2);
    const typed = '\u{fb2c}'.repeat(MAX_PASSWORD_LENGTH);
    expect(await set(all[0]!, roomPasswordSchema.parse(typed))).toBe('ok');
    expect(await enter(all[1]!, code, typed)).toBe('ok');
  });

  test('a wrong password leaves the player in the room they are in', async () => {
    const { all, code } = await locked(2);
    const own = await create(all[1]!);
    expect(await enter(all[1]!, code, 'wrong')).toBe('wrong_password');
    // Still the host there.
    expect(await set(all[1]!, 'mine')).toBe('ok');
    expect(all[1]!.seen.at(-1)!.code).toBe(own);
  });

  test('players with a place come back without it, but not after leaving', async () => {
    const { url, all, code } = await locked(2);
    const [alice, bob] = all as [Visitor, Visitor];
    await enter(bob, code, PASSWORD);
    bob.client.disconnect();
    await vi.waitFor(() => expect(alice.seen.at(-1)!.players[1]).toMatchObject({ online: false }));
    const back = await visit(url, bob.token);
    expect(await enter(back, code)).toBe('ok');
    await leave(back);
    expect(await enter(back, code)).toBe('password_needed');
  });

  test('the host sets, changes and removes it, and nobody is sent away', async () => {
    const { all } = await visitors(4);
    const [alice, bob, carol, dan] = all as [Visitor, Visitor, Visitor, Visitor];
    const code = await create(alice);
    await enter(bob, code);
    expect(await set(bob, 'mine')).toBe('not_host');
    expect(await set(dan, 'mine')).toBe('not_host');
    expect(await set(alice, 'first')).toBe('ok');
    await vi.waitFor(() => expect(bob.seen.at(-1)).toMatchObject({ locked: true }));
    expect(bob.seen.at(-1)!.players).toHaveLength(2);
    expect(await set(alice, 'second')).toBe('ok');
    expect(await enter(carol, code, 'first')).toBe('wrong_password');
    expect(await enter(carol, code, 'second')).toBe('ok');
    expect(await set(alice, null)).toBe('ok');
    expect(await enter(dan, code)).toBe('ok');
    expect(dan.seen.at(-1)).toMatchObject({ locked: false });
  });

  test('a removed player does not come back with it', async () => {
    const { all, code } = await locked(2);
    const [alice, bob] = all as [Visitor, Visitor];
    await enter(bob, code, PASSWORD);
    await alice.client.emitWithAck('kickPlayer', { playerId: bob.me.playerId });
    expect(await enter(bob, code, PASSWORD)).toBe('kicked');
  });

  test.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['invisible', ' \u{200b}\u{202e}'],
    ['too long', 'x'.repeat(151)],
    ['a number', 1],
    ['an object', { $ne: null }],
    ['a list', ['x']],
  ])('one that is %s is invalid', async (_, password) => {
    const { all, code } = await locked(2);
    expect(await enter(all[1]!, code, password)).toBe('invalid_message');
    expect(await set(all[0]!, password)).toBe('invalid_message');
  });

  test('is never sent or logged, and only a salted hash is kept', async () => {
    const lines: string[] = [];
    const { all, code } = await locked(2, { log: new Log((line) => lines.push(line)) });
    const [alice, bob] = all as [Visitor, Visitor];
    const received: unknown[] = [];
    for (const { client } of all) client.onAny((...message: unknown[]) => received.push(message));
    await enter(bob, code, 'a wrong one');
    await enter(bob, code, PASSWORD);
    await set(alice, 'another one');
    await vi.waitFor(() => expect(received.length).toBeGreaterThan(2));
    const everything = JSON.stringify([received, alice.seen, bob.seen, lines]);
    expect(lines.length).toBeGreaterThan(0);
    for (const text of ['secret', 'a wrong one', 'another one', 'salt', 'hash']) {
      expect(everything).not.toContain(text);
    }

    const [one, other] = [hashPassword(PASSWORD), hashPassword(PASSWORD)];
    expect(one.hash.equals(other.hash)).toBe(false);
    expect(Buffer.concat([one.salt, one.hash]).includes(PASSWORD)).toBe(false);
  });

  test('the list of rooms says that there is one', () => {
    vi.useFakeTimers();
    try {
      const rooms = new Rooms(undefined, undefined, undefined, games);
      const [visitor, host] = [fakeSocket(), randomPlayer()];
      const lists: OpenRoom[][] = [];
      const events = visitor as unknown as NodeJS.EventEmitter;
      events.on('openRooms', ({ rooms: list }: { rooms: OpenRoom[] }) => lists.push(list));
      rooms.watchRooms(visitor, 'poker');
      const poker = games.find(({ manifest }) => manifest.id === 'poker')!.manifest;
      rooms.create(fakeSocket(), host, { id: 'poker', config: defaultConfig(poker) }, PASSWORD);
      vi.advanceTimersByTime(1000);
      expect(lists.at(-1)).toMatchObject([{ locked: true }]);
      rooms.setPassword(host, null);
      vi.advanceTimersByTime(1000);
      expect(lists.at(-1)).toMatchObject([{ locked: false }]);
    } finally {
      vi.useRealTimers();
    }
  });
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

describe('animals', () => {
  /** A full room, with the players who are in it. */
  function full(change: (player: Player, i: number) => Player = (player) => player) {
    const rooms = new Rooms();
    const seen: Room[] = [];
    const all = Array.from({ length: MAX_ROOM_PLAYERS }, (_, i) => {
      const socket = fakeSocket(`198.51.100.${i}`);
      // A fake socket hears its own events.
      if (i === 0) (socket as unknown as NodeJS.EventEmitter).on('room', (room) => seen.push(room));
      // All of them are the same animal at first.
      let player = randomPlayer();
      while (player.avatar !== 'otter') player = randomPlayer();
      return { socket, player: change(player, i) };
    });
    const code = rooms.create(all[0]!.socket, all[0]!.player);
    for (const { socket, player } of all.slice(1)) rooms.join(socket, player, code);
    return { rooms, code, all, last: () => seen.at(-1)!.players };
  }
  const avatars = (players: readonly Player[]) => players.map(({ avatar }) => avatar);

  test('everyone in a full room is another one, and is named after it', () => {
    for (let round = 0; round < 20; round++) {
      const players = full().last();
      expect(new Set(avatars(players)).size).toBe(MAX_ROOM_PLAYERS);
      expect(players[0]!.avatar).toBe('otter');
      for (const { name, avatar } of players) {
        expect(name.toLowerCase()).toMatch(new RegExp(`^[a-z]+ ${avatar}$`));
      }
    }
  });

  test('a name that the player typed does not change, even one that looks like ours', () => {
    const typed = (i: number) => (i === 1 ? 'Brave Otter' : `Player ${i}`);
    const { last } = full((player, i) => ({ ...player, name: typed(i) }));
    expect(last().map(({ name }) => name)).toEqual(last().map((_, i) => typed(i)));
    expect(new Set(avatars(last())).size).toBe(MAX_ROOM_PLAYERS);
  });

  test('stays the same with a new name, after coming back, and after leaving if it is free', () => {
    const { rooms, code, all, last } = full();
    const before = avatars(last());
    const [, , ben] = all;
    rooms.update({ ...ben!.player, name: 'Ben' });
    expect(last()[2]).toMatchObject({ name: 'Ben', avatar: before[2] });
    ben!.socket.disconnect();
    rooms.join(fakeSocket(), ben!.player, code);
    expect(avatars(last())).toEqual(before);

    rooms.leave(ben!.player);
    rooms.join(fakeSocket(), ben!.player, code);
    expect(avatars(last()).at(-1)).toBe(before[2]);

    // Someone else took it meanwhile.
    rooms.leave(ben!.player);
    rooms.leave(all[3]!.player);
    rooms.join(fakeSocket(), { ...randomPlayer(), avatar: before[2]! }, code);
    rooms.join(fakeSocket(), ben!.player, code);
    expect(avatars(last()).at(-2)).toBe(before[2]);
    expect(new Set(avatars(last())).size).toBe(MAX_ROOM_PLAYERS);
  });

  test('an offline player keeps the animal', () => {
    const rooms = new Rooms();
    const [host, guest] = [randomPlayer(), randomPlayer()];
    const [socket, offline] = [fakeSocket(), fakeSocket()];
    let room: Room | undefined;
    (socket as unknown as NodeJS.EventEmitter).on('room', (latest: Room) => (room = latest));
    const code = rooms.create(socket, host);
    rooms.join(offline, guest, code);
    const { avatar } = room!.players[1]!;
    offline.disconnect();
    rooms.join(fakeSocket(), { ...randomPlayer(), avatar }, code);
    expect(room!.players.map((player) => player.avatar === avatar)).toEqual([false, true, false]);
  });

  test('saving a random name without a change does not make it a typed one', () => {
    const [identities, rooms] = [new Identities(), new Rooms()];
    const socket = fakeSocket();
    const { me } = identities.hello(socket, null);
    const code = rooms.create(fakeSocket(), { ...randomPlayer(), avatar: me.avatar });
    let room: Room | undefined;
    (socket as unknown as NodeJS.EventEmitter).on('room', (latest: Room) => (room = latest));
    rooms.join(socket, identities.playerOf(socket), code);
    const before = room!.players[1]!;
    expect(before.name).not.toBe(me.name);
    rooms.update(identities.rename(socket, me.name));
    expect(room!.players[1]).toEqual(before);
    rooms.update(identities.rename(socket, 'Sam'));
    expect(room!.players[1]).toEqual({ ...before, name: 'Sam' });
  });

  test('a player is the own animal again in a room where it is free', () => {
    const { rooms, all } = full();
    const seen: Room[] = [];
    const socket = fakeSocket();
    (socket as unknown as NodeJS.EventEmitter).on('room', (room) => seen.push(room));
    rooms.create(socket, all[5]!.player);
    expect(seen.at(-1)!.players).toMatchObject([all[5]!.player]);
  });
});

const online = (room: Room | undefined) => room?.players.map((player) => player.online);

describe('the host', () => {
  const kick = ({ client }: Visitor, playerId: string) =>
    client.timeout(2000).emitWithAck('kickPlayer', { playerId });
  const refused = (code: string) => ({ ok: false, error: { code } });

  test('is the player who made the room, and the next in line when they leave', async () => {
    const { all } = await visitors(3);
    const [alice, bob, carol] = all as [Visitor, Visitor, Visitor];
    const code = await create(alice);
    await join(bob, code);
    await join(carol, code);
    expect(carol.seen.at(-1)?.hostId).toBe(alice.me.playerId);

    await leave(alice);
    await vi.waitFor(() => expect(carol.seen.at(-1)?.hostId).toBe(bob.me.playerId));
    // Coming back does not make them host again.
    await join(alice, code);
    expect(alice.seen.at(-1)?.hostId).toBe(bob.me.playerId);
  });

  test('can kick, and the kicked player cannot come back to that room', async () => {
    const { url, all } = await visitors(2);
    const [alice, bob] = all as [Visitor, Visitor];
    const code = await create(alice);
    await join(bob, code);
    const told = new Promise((resolve) => bob.client.once('kicked', resolve));
    const before = bob.seen.length;

    expect(await kick(alice, bob.me.playerId)).toEqual({ ok: true, data: {} });
    expect(await told).toEqual({ code });
    expect(ids(alice.seen.at(-1))).toEqual([alice.me.playerId]);
    expect(await join(bob, code)).toBe('kicked');
    expect(await join(await visit(url, bob.token), code)).toBe('kicked');
    expect(bob.seen).toHaveLength(before);

    const other = await visit(url, bob.token);
    expect(await create(other)).not.toBe(code);
  });

  test('can kick a player who has just left, wherever they are now', async () => {
    const { all } = await visitors(2);
    const [alice, bob] = all as [Visitor, Visitor];
    const code = await create(alice);
    await join(bob, code);
    const other = await create(bob);

    expect(await kick(alice, bob.me.playerId)).toMatchObject({ ok: true });
    expect(bob.seen.at(-1)?.code).toBe(other);
    expect(await join(bob, other)).toBe('ok');
    expect(await join(bob, code)).toBe('kicked');
  });

  test('can kick an offline player, which frees their place', async () => {
    const { url, all } = await visitors(MAX_ROOM_PLAYERS + 1);
    const [alice, bob] = all as [Visitor, Visitor];
    const last = all.at(-1)!;
    const code = await create(alice);
    for (const visitor of all.slice(1, -1)) await join(visitor, code);
    bob.client.disconnect();
    await vi.waitFor(() => expect(online(alice.seen.at(-1))).toContain(false));
    expect(await join(last, code)).toBe('room_full');

    await kick(alice, bob.me.playerId);
    expect(await join(last, code)).toBe('ok');
    expect(await join(await visit(url, bob.token), code)).toBe('kicked');
  });

  test('nobody else can kick', async () => {
    const { url, all } = await visitors(4);
    const [alice, bob, carol, outsider] = all as [Visitor, Visitor, Visitor, Visitor];
    const code = await create(alice);
    await join(bob, code);
    await join(carol, code);
    await create(outsider);

    expect(await kick(bob, carol.me.playerId)).toMatchObject(refused('not_host'));
    expect(await kick(bob, alice.me.playerId)).toMatchObject(refused('not_host'));
    // Host of another room: allowed to ask, but that player is not in their room.
    await kick(outsider, carol.me.playerId);
    expect(await join(carol, outsider.seen[0]!.code)).toBe('ok');
    expect(await join(carol, code)).toBe('ok');
    expect(
      await open(url).emitWithAck('kickPlayer', { playerId: carol.me.playerId }),
    ).toMatchObject(refused('no_player'));
    await leave(alice);
    expect(await kick(alice, carol.me.playerId)).toMatchObject(refused('not_host'));
    await vi.waitFor(() =>
      expect(ids(carol.seen.at(-1))).toEqual([bob.me.playerId, carol.me.playerId]),
    );
  });

  test('cannot kick themselves', async () => {
    const { all } = await visitors(1);
    const alice = all[0]!;
    const code = await create(alice);
    await kick(alice, alice.me.playerId);
    expect(alice.seen).toHaveLength(1);
    expect(await join(alice, code)).toBe('ok');
  });

  test.each([['__proto__'], [''], [null], [7]])('kicking %j is refused', async (playerId) => {
    const { all } = await visitors(1);
    await create(all[0]!);
    expect(await kick(all[0]!, playerId as string)).toMatchObject(refused('invalid_message'));
  });
});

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
    const rooms = new Rooms(undefined, undefined, undefined, [], new Log(() => {}));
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
    return ids(look(rooms, code))?.slice(0, -1) ?? null;
  }

  function look(rooms: Rooms, code: string): Room | undefined {
    const socket = fakeSocket();
    const me = randomPlayer();
    let seen: Room | undefined;
    socket.on('room' as never, (room: Room) => {
      seen ??= room;
    });
    try {
      rooms.join(socket, me, code);
    } catch {
      return undefined;
    }
    rooms.leave(me);
    return seen;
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

  test('the log says when a room is made and deleted', () => {
    const lines: string[] = [];
    const log = new Log((line) => lines.push(line));
    const rooms = new Rooms(undefined, undefined, undefined, undefined, log);
    const socket = fakeSocket();
    const room = rooms.create(socket, randomPlayer());
    socket.disconnect();
    vi.advanceTimersByTime(minutes(10));
    expect(lines.map((line) => JSON.parse(line) as object)).toMatchObject([
      { event: 'room created', room },
      { event: 'room deleted', room },
    ]);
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

  test.each([
    [59, 0],
    [60, 1],
  ])('a host offline for %d seconds: the host is player %d', (seconds, expected) => {
    const { rooms, code, visitors } = setup(3);
    visitors[0]!.socket.disconnect();
    vi.advanceTimersByTime(seconds * 1000);
    expect(look(rooms, code)?.hostId).toBe(visitors[expected]!.player.playerId);
  });

  test('everyone is told about the new host at once', () => {
    const { visitors } = setup(2);
    const [alice, bob] = visitors;
    const hosts: string[] = [];
    bob!.socket.on('room' as never, ({ hostId }: Room) => void hosts.push(hostId));
    alice!.socket.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(hosts).toEqual([alice!.player.playerId, bob!.player.playerId]);
  });

  test('a host who is back within a minute stays host', () => {
    const { rooms, code, visitors } = setup(2);
    const [alice] = visitors;
    alice!.socket.disconnect();
    vi.advanceTimersByTime(59_000);
    rooms.join(fakeSocket(), alice!.player, code);
    vi.advanceTimersByTime(minutes(5));
    expect(look(rooms, code)?.hostId).toBe(alice!.player.playerId);
  });

  test('offline players are passed over, and do not become host by being away', () => {
    const { rooms, code, visitors } = setup(3);
    const [alice, bob, carol] = visitors;
    bob!.socket.disconnect();
    vi.advanceTimersByTime(minutes(2));
    expect(look(rooms, code)?.hostId).toBe(alice!.player.playerId);
    rooms.leave(alice!.player);
    expect(look(rooms, code)?.hostId).toBe(carol!.player.playerId);
  });

  test('with everyone away, the first to come back becomes host', () => {
    const { rooms, code, visitors } = setup(2);
    const [alice, bob] = visitors;
    alice!.socket.disconnect();
    bob!.socket.disconnect();
    vi.advanceTimersByTime(minutes(2));
    rooms.join(fakeSocket(), bob!.player, code);
    rooms.join(fakeSocket(), alice!.player, code);
    expect(look(rooms, code)?.hostId).toBe(bob!.player.playerId);
  });

  test('a room holds 8 places for one network; the one offline longest is given up', () => {
    const { rooms, code, visitors } = setup();
    const { player: host } = visitors[0]!;
    const comeAndGo = (address: string) => {
      const player = randomPlayer();
      const socket = fakeSocket(address);
      rooms.join(socket, player, code);
      socket.disconnect();
      return player.playerId;
    };
    const other = comeAndGo('198.51.100.1');
    // Also from many IPv6 networks of one customer.
    const many = Array.from({ length: 30 }, (_, i) => comeAndGo(`2001:db8:1:${i}`));
    expect(inside(rooms, code)).toEqual([host.playerId, other, ...many.slice(-8)]);
  });

  test('coming back or leaving frees a held place', () => {
    const { rooms, code, visitors } = setup(10);
    const all = visitors.map(({ player }) => player.playerId);
    for (let i = 0; i < 3; i++) {
      for (const visitor of visitors.slice(1, 9)) {
        visitor.socket.disconnect();
      }
      for (const visitor of visitors.slice(1, 9)) {
        visitor.socket = fakeSocket();
        rooms.join(visitor.socket, visitor.player, code);
      }
    }
    visitors[9]!.socket.disconnect();
    expect(inside(rooms, code)).toEqual(all);
    rooms.leave(visitors[1]!.player);
    for (const visitor of visitors.slice(2, 9)) visitor.socket.disconnect();
    expect(inside(rooms, code)).toEqual(all.filter((id) => id !== all[1]));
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
