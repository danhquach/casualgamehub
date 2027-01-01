import { defaultConfig, type GameManifest } from '@hub/game-sdk';
import { game as counter } from '@hub/game-sdk/fixtures/counter';
import { MAX_ROOM_PLAYERS, type ChosenGame, type MatchInfo, type Player, type Room } from '@hub/protocol';
import { games } from '@hub/registry/server';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Log } from './log';
import type { Game } from './match';
import { randomPlayer } from './random-player';
import { Rooms } from './rooms';
import type { HubSocket } from './sockets';
import { bots as testPlayers } from './test-bots';
import { fakeSocket } from './test-server';

/** Bots in rooms. The clock is a fake one, so whole matches take no time. */

beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2030, 0) }));
afterEach(() => void vi.useRealTimers());

interface Person {
  me: Player;
  socket: HubSocket;
  room: Room;
  view: { view: unknown } | null;
}

function person(me = randomPlayer()): Person {
  const socket = fakeSocket();
  const person: Person = { me, socket, room: null as unknown as Room, view: null };
  socket.on('room' as never, ((room: Room) => (person.room = room)) as never);
  socket.on('view' as never, ((view: { view: unknown }) => (person.view = view)) as never);
  return person;
}

const chosen = (manifest: GameManifest): ChosenGame => ({
  id: manifest.id,
  config: defaultConfig(manifest),
});

function start(game: Game = counter as Game, lines: string[] = []) {
  const all = [...new Set([game, counter as Game, ...games])];
  const log = new Log((line) => lines.push(line));
  const rooms = new Rooms(undefined, undefined, undefined, all, log);
  const host = person();
  const code = rooms.create(host.socket, host.me, chosen(game.manifest));
  const join = (guest = person()) => {
    rooms.join(guest.socket, guest.me, code);
    return guest;
  };
  return { rooms, host, code, join };
}

const botsIn = ({ players }: Room) => players.filter(({ bot }) => bot);
const code = (work: () => unknown) => {
  try {
    work();
    return 'ok';
  } catch (error) {
    return (error as { code: string }).code;
  }
};

test('a bot says what it is, and is another animal than everyone else', () => {
  const { rooms, host } = start();
  for (let i = 0; i < 3; i++) rooms.addBot(host.me);
  const { players } = host.room;
  expect(players.map(({ bot, online }) => [bot, online])).toEqual([
    [false, true],
    ...Array(3).fill([true, true]),
  ]);
  for (const { name, avatar } of botsIn(host.room)) {
    expect(name.toLowerCase()).toBe(`bot ${avatar}`);
  }
  expect(new Set(players.map(({ avatar }) => avatar)).size).toBe(4);
});

test('only the host adds and removes bots, only between matches, and only for a game', () => {
  const { rooms, host, join } = start();
  const guest = join();
  expect(code(() => rooms.addBot(guest.me))).toBe('not_host');
  rooms.addBot(host.me);
  const { playerId } = botsIn(host.room)[0]!;
  expect(code(() => rooms.kick(guest.me, playerId))).toBe('not_host');
  rooms.startMatch(host.me);
  expect(code(() => rooms.addBot(host.me))).toBe('match_running');
  expect(code(() => rooms.kick(host.me, playerId))).toBe('match_running');

  const other = start();
  other.rooms.addBot(other.host.me);
  other.rooms.kick(other.host.me, botsIn(other.host.room)[0]!.playerId);
  expect(botsIn(other.host.room)).toEqual([]);
  other.rooms.chooseGame(other.host.me, null);
  expect(code(() => other.rooms.addBot(other.host.me))).toBe('no_match');
});

test('there are never more bots than places in the game, and they make room for people', () => {
  const { rooms, host, join } = start();
  for (let i = 0; i < 3; i++) rooms.addBot(host.me);
  expect(code(() => rooms.addBot(host.me))).toBe('player_count');
  const guest = join();
  expect(botsIn(host.room)).toHaveLength(2);
  rooms.setWatching(guest.me, true);
  rooms.addBot(host.me);
  rooms.setWatching(guest.me, false);
  expect(botsIn(host.room)).toHaveLength(2);
  const duel = games.find(({ manifest }) => manifest.maxPlayers === 2)!;
  rooms.chooseGame(host.me, chosen(duel.manifest));
  expect(botsIn(host.room)).toHaveLength(0);
});

test('someone can join a room that is full because of bots, but not with a wrong password', () => {
  const { rooms, host, join } = start();
  for (let i = 2; i < MAX_ROOM_PLAYERS; i++) rooms.setWatching(join().me, true);
  rooms.addBot(host.me);
  expect(host.room.players).toHaveLength(MAX_ROOM_PLAYERS);
  rooms.setPassword(host.me, 'secret');
  const guest = person();
  const enter = (password?: string) =>
    code(() => rooms.join(guest.socket, guest.me, host.room.code, password));
  expect(enter()).toBe('password_needed');
  expect(enter('nope')).toBe('wrong_password');
  expect(botsIn(host.room)).toHaveLength(1);
  expect(enter('secret')).toBe('ok');
  expect(host.room.players).toHaveLength(MAX_ROOM_PLAYERS);
  expect(botsIn(host.room)).toHaveLength(0);
});

test('bots do not count as players, are never host, and keep no room', () => {
  const { rooms, host, join } = start();
  const guest = join();
  rooms.addBot(host.me);
  const visitor = person();
  let open: unknown;
  visitor.socket.on('openRooms' as never, ((list: unknown) => (open = list)) as never);
  rooms.watchRooms(visitor.socket, 'counter');
  expect(open).toMatchObject({ rooms: [{ players: 2 }] });
  expect(rooms.counts()).toMatchObject({ players: 2 });

  rooms.leave(host.me);
  expect(guest.room.hostId).toBe(guest.me.playerId);
  rooms.startMatch(guest.me);
  expect(rooms.counts().matches).toBe(1);
  rooms.leave(guest.me);
  expect(rooms.counts()).toEqual({ rooms: 0, players: 0, matches: 0 });
  vi.advanceTimersByTime(11 * 60_000);
  expect(code(() => join())).toBe('room_not_found');
});

test.each([
  ['leaves', 0],
  ['stays away', 11 * 60_000],
])('a match of bots stops when the last person %s', (_, ms) => {
  const lines: string[] = [];
  const poker = games.find(({ manifest }) => manifest.id === 'poker')!;
  const { rooms, host } = start(poker, lines);
  for (let i = 0; i < 7; i++) rooms.addBot(host.me);
  rooms.startMatch(host.me);
  vi.advanceTimersByTime(5_000);
  if (ms) (host.socket as unknown as { disconnect(): void }).disconnect();
  else rooms.leave(host.me);
  vi.advanceTimersByTime(ms);
  expect(lines.filter((line) => line.includes('match ended'))).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(ms ? 0 : 1);
});

test('after a match, a bot makes room for someone who came meanwhile', () => {
  const { rooms, host, join } = start(games.find(({ manifest }) => manifest.id === 'sea-battle')!);
  rooms.addBot(host.me);
  rooms.startMatch(host.me);
  join();
  expect(host.room.players).toHaveLength(3);
  // The host never shoots, which loses the match.
  vi.advanceTimersByTime(20 * 60_000);
  expect(host.room.match!.status).toBe('over');
  expect(botsIn(host.room)).toEqual([]);
  rooms.startMatch(host.me);
  expect(host.room.match!.status).toBe('playing');
});

test('a bot can end the match that it then has to leave', () => {
  let over = false;
  const short = {
    ...counter,
    bot: () => ({ action: { add: 1 }, waitMs: 1 }),
    applyAction: (_ctx: unknown, state: unknown) => {
      over = true;
      return { ok: true, state };
    },
    outcome: () => (over ? { winners: [] } : null),
    manifest: { ...counter.manifest, maxPlayers: 2 },
  } as unknown as Game;
  const { rooms, host, join } = start(short);
  rooms.addBot(host.me);
  rooms.startMatch(host.me);
  join();
  expect(() => vi.advanceTimersByTime(1_000)).not.toThrow();
  expect(host.room.match!.status).toBe('over');
  expect(botsIn(host.room)).toEqual([]);
});

test('in Word Spies, there is time to change the teams before bots start the match', () => {
  const { rooms, host } = start(games.find(({ manifest }) => manifest.id === 'word-spies')!);
  for (let i = 0; i < 3; i++) rooms.addBot(host.me);
  rooms.startMatch(host.me);
  const phase = () => (host.view!.view as { phase: string }).phase;
  const join = (team: string, actionId = randomUUID()) => {
    const payload = { type: 'join', team, role: 'guesser' };
    rooms.act(host.me, { matchId: host.room.match!.matchId, actionId, payload });
  };
  join('sun');
  vi.advanceTimersByTime(9_000);
  join('moon');
  const last = randomUUID();
  join('sun', last);
  vi.advanceTimersByTime(9_000);
  // Sent again, which changes nothing.
  join('sun', last);
  expect(phase()).toBe('setup');
  vi.advanceTimersByTime(20_000);
  expect(phase()).not.toBe('setup');
});

test('bots stop while nobody is there, and go on when someone comes back', () => {
  const { rooms, host, join } = start();
  rooms.addBot(host.me);
  rooms.addBot(host.me);
  const moves = vi.spyOn(rooms, 'act');
  rooms.startMatch(host.me);
  rooms.act(host.me, {
    matchId: host.room.match!.matchId,
    actionId: randomUUID(),
    payload: { add: 1 },
  });
  (host.socket as unknown as { disconnect(): void }).disconnect();
  vi.advanceTimersByTime(5_000);
  expect(moves).toHaveBeenCalledTimes(1);
  join(person(host.me));
  vi.advanceTimersByTime(1_000);
  expect(moves.mock.calls.length).toBeGreaterThan(1);
});

test('a bot that fails does not end the match, and is logged', () => {
  const lines: string[] = [];
  const broken = {
    ...counter,
    bot: () => {
      throw new Error('oops');
    },
  } as unknown as Game;
  const { rooms, host } = start(broken, lines);
  rooms.addBot(host.me);
  rooms.startMatch(host.me);
  vi.advanceTimersByTime(1_000);
  expect(host.room.match!.status).toBe('playing');
  expect(lines.some((line) => line.includes('bot failed'))).toBe(true);
});

test('a bot that is refused does not try again and again', () => {
  const lines: string[] = [];
  const cheat = { ...counter, bot: () => ({ action: { add: 99 }, waitMs: 1 }) } as unknown as Game;
  const { rooms, host } = start(cheat, lines);
  rooms.addBot(host.me);
  rooms.startMatch(host.me);
  vi.advanceTimersByTime(1_000);
  expect(lines.filter((line) => line.includes('bot refused'))).toHaveLength(1);
});

test('a game that fails on the action of a bot is logged as that', () => {
  const lines: string[] = [];
  const broken = {
    ...counter,
    bot: () => ({ action: { add: 1 }, waitMs: 1 }),
    applyAction: () => {
      throw new Error('oops');
    },
  } as unknown as Game;
  const { rooms, host } = start(broken, lines);
  rooms.addBot(host.me);
  rooms.startMatch(host.me);
  vi.advanceTimersByTime(1_000);
  expect(host.room.match!.status).toBe('failed');
  expect(lines.some((line) => line.includes('match failed'))).toBe(true);
  expect(lines.some((line) => line.includes('bot refused'))).toBe(false);
});

test('bots play the next match, too', () => {
  const { rooms, host } = start();
  rooms.addBot(host.me);
  for (let match = 0; match < 2; match++) {
    rooms.startMatch(host.me);
    vi.advanceTimersByTime(30 * 60_000);
    expect(host.room.match!.status).toBe('over');
  }
});

describe.each(games.map((game) => [game.manifest.id, game] as const))('%s', (id, game) => {
  test('a person plays a full match against bots', () => {
    const lines: string[] = [];
    const { rooms, host } = start(game, lines);
    while (host.room.players.length < game.manifest.minPlayers) rooms.addBot(host.me);
    rooms.startMatch(host.me);
    const match = (): MatchInfo => host.room.match!;
    const seat = match().seats.find(({ player }) => player.playerId === host.me.playerId)!.id;
    for (let i = 0; i < 20_000 && match().status === 'playing'; i++) {
      const payload = testPlayers[id]!(host.view!.view as never, seat, Date.now());
      if (payload) {
        code(() =>
          rooms.act(host.me, { matchId: match().matchId, actionId: randomUUID(), payload }),
        );
      }
      vi.advanceTimersByTime(1000);
    }
    expect(match().status).toBe('over');
    expect(lines.filter((line) => /failed|refused/.test(line))).toEqual([]);
  });
});
