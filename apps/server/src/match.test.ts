import type { SeatId } from '@hub/game-sdk';
import { game as counter, TURN_MS, type State } from '@hub/game-sdk/fixtures/counter';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HubError } from './hub-error';
import { Log } from './log';
import { Match, type Game } from './match';
import { randomPlayer } from './random-player';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A match of the counter game, with some parts of it replaced. */
function start(broken: Partial<typeof counter> = {}, target = 20) {
  const players = [randomPlayer(), randomPlayer()];
  const [alice, bob] = players.map((player) => player.playerId) as [string, string];
  const onDeadline = vi.fn();
  const game = { ...counter, ...broken } as Game;
  const lines: string[] = [];
  const log = new Log((line) => lines.push(line)).with({ room: 'BCDFGH' });
  const match = new Match(game, { target }, players, onDeadline, log);
  const logged = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  let actions = 0;
  /** Gives "ok" or the error code. */
  const act = (playerId: string, payload: unknown, actionId = uuid(++actions)): string => {
    try {
      match.act(playerId, { matchId: match.id, actionId, payload });
      return 'ok';
    } catch (error) {
      if (error instanceof HubError) return error.code;
      throw error;
    }
  };
  const see = (playerId: string) => match.viewFor(playerId)!.view as Record<string, unknown>;
  return { match, alice, bob, act, see, onDeadline, logged };
}

test('an action changes the match and the version', () => {
  const { match, alice, bob, act, see } = start();
  const { version } = match;
  expect(act(alice, { add: 1 })).toBe('ok');
  expect(match.version).toBe(version + 1);
  expect(see(bob)).toMatchObject({ turn: 'seat-2' });
  expect(see(bob).total).toBeGreaterThan(0);
});

test('the same action id counts once, but not for another player', () => {
  const { match, alice, bob, act } = start();
  expect(act(alice, { add: 1 }, uuid(1))).toBe('ok');
  const { version } = match;
  expect(act(alice, { add: 1 }, uuid(1))).toBe('ok');
  expect(match.version).toBe(version);
  expect(act(bob, { add: 1 }, uuid(1))).toBe('ok');
  expect(match.version).toBe(version + 1);
});

test('many actions of one player do not make the match forget those of another', () => {
  const { match, alice, bob, act } = start({ applyAction: (_ctx, state) => ({ ok: true, state }) });
  act(bob, { add: 1 }, uuid(9999));
  for (let i = 0; i < 300; i++) act(alice, { add: 1 });
  const { version } = match;
  act(bob, { add: 1 }, uuid(9999));
  expect(match.version).toBe(version);
});

test('a refused action can be sent again with the same id', () => {
  const { alice, bob, act } = start();
  expect(act(bob, { add: 1 }, uuid(1))).toBe('refused');
  expect(act(alice, { add: 1 })).toBe('ok');
  expect(act(bob, { add: 1 }, uuid(1))).toBe('ok');
});

test('a refused action passes on the reason of the game and changes nothing', () => {
  const { match, bob } = start();
  const before = match.viewFor(bob);
  expect(() => match.act(bob, { matchId: match.id, actionId: uuid(1), payload: { add: 1 } })).toThrow(
    expect.objectContaining({ code: 'refused', reason: 'It is not your turn.' }),
  );
  expect(match.viewFor(bob)).toEqual(before);
});

test.each([
  undefined,
  null,
  [],
  { add: 4 },
  { add: '1' },
  { add: 1, seat: 'seat-2' },
  JSON.parse('{"add":1,"__proto__":{"admin":true}}'),
])('an action the schema does not allow is refused: %j', (payload) => {
  const { match, alice, act } = start();
  const { version } = match;
  expect(act(alice, payload)).toBe('invalid_message');
  expect(match.version).toBe(version);
  expect(match.running).toBe(true);
});

test('someone without a seat cannot act and sees what spectators see', () => {
  const { act, see } = start();
  const stranger = randomPlayer().playerId;
  expect(act(stranger, { add: 1 })).toBe('not_seated');
  expect(see(stranger).lucky).toBeNull();
});

test('each player sees only their own secret', () => {
  const setup: typeof counter.setup = (...args) => ({
    ...counter.setup(...args),
    lucky: { 'seat-1': 1, 'seat-2': 3 },
  });
  const { alice, bob, see } = start({ setup });
  expect(see(alice).lucky).toBe(1);
  expect(see(bob).lucky).toBe(3);
});

test('a deadline goes off once, at its time', () => {
  const onDeadline = vi.spyOn(counter, 'onDeadline');
  const { match, alice, see } = start();
  vi.advanceTimersByTime(TURN_MS - 1);
  expect(onDeadline).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onDeadline).toHaveBeenCalledTimes(1);
  expect(onDeadline.mock.calls[0]![2]).toBe('turn-1');
  expect(see(alice).turn).toBe('seat-2');
  vi.advanceTimersByTime(TURN_MS);
  expect(onDeadline).toHaveBeenCalledTimes(2);
  expect(match.running).toBe(true);
});

test('a deadline that was replaced does not go off', () => {
  const { alice, act, see, onDeadline } = start();
  vi.advanceTimersByTime(TURN_MS - 1000);
  act(alice, { add: 1 });
  vi.advanceTimersByTime(TURN_MS - 1);
  expect(onDeadline).not.toHaveBeenCalled();
  expect(see(alice).turn).toBe('seat-2');
  vi.advanceTimersByTime(1);
  expect(onDeadline).toHaveBeenCalledTimes(1);
});

test('a change that keeps the deadline does not restart its time', () => {
  const { match, bob, onDeadline } = start();
  vi.advanceTimersByTime(TURN_MS - 1);
  match.setStatus(bob, 'offline');
  vi.advanceTimersByTime(1);
  expect(onDeadline).toHaveBeenCalledTimes(1);
});

test('a deadline further away than one timer can wait still works', () => {
  const timer = vi.spyOn(globalThis, 'setTimeout');
  const at = Date.now() + 2 ** 31 + 5000;
  const { onDeadline } = start({
    deadline: (state) => (state.turnNumber === 1 ? { id: 'far', at } : null),
  });
  // Node runs a timer that is too long at once, again and again. Fake timers do not.
  for (const [, ms] of timer.mock.calls) expect(ms).toBeLessThan(2 ** 31);
  vi.advanceTimersByTime(2 ** 31 + 4999);
  expect(onDeadline).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onDeadline).toHaveBeenCalledTimes(1);
});

test('the game hears about players who go offline, come back and leave', () => {
  const onSeatStatus = vi.fn((_ctx: unknown, state: State) => state);
  const { match, alice } = start({ onSeatStatus });
  match.setStatus(alice, 'online');
  for (const status of ['offline', 'online', 'left', 'online'] as const) {
    match.setStatus(alice, status);
  }
  const heard = onSeatStatus.mock.calls.map((call) => (call as unknown[]).slice(2));
  expect(heard).toEqual([
    ['seat-1', 'offline'],
    ['seat-1', 'online'],
    ['seat-1', 'left'],
  ]);
});

test('a player who left has no seat any more', () => {
  const { match, alice, act, see } = start({ onSeatStatus: (_ctx, state) => state });
  match.setStatus(alice, 'left');
  expect(act(alice, { add: 1 })).toBe('not_seated');
  expect(see(alice).lucky).toBeNull();
  expect(match.info().seats[0]!.status).toBe('left');
});

test('the outcome ends the match, and no deadline follows', () => {
  const { match, alice, bob, act, onDeadline } = start({}, 10);
  while (match.running) {
    act(alice, { add: 3 });
    act(bob, { add: 3 });
  }
  const { status, winners } = match.info();
  expect(status).toBe('over');
  expect(winners).toHaveLength(1);
  expect(act(alice, { add: 1 })).toBe('no_match');
  expect(match.viewFor(alice)).not.toBeNull();
  vi.advanceTimersByTime(10 * TURN_MS);
  expect(onDeadline).not.toHaveBeenCalled();
});

test('a match that everyone left is over, without asking the game', () => {
  const { match, alice, bob } = start({ onSeatStatus: (_ctx, state) => state });
  match.setStatus(alice, 'left');
  expect(match.running).toBe(true);
  match.setStatus(bob, 'left');
  expect(match.info()).toMatchObject({ status: 'over', winners: [] });
  expect(vi.getTimerCount()).toBe(0);
});

const cycle: Record<string, unknown> = {};
cycle.self = cycle;

const broken = () => {
  throw new Error('broken game');
};

test.each<[string, Partial<typeof counter>]>([
  ['applyAction', { applyAction: broken }],
  ['applyAction, giving no state', { applyAction: () => ({ ok: true }) as never }],
  ['outcome', { outcome: (state) => (state.total > 0 ? broken() : null) }],
  ['deadline', { deadline: (state) => (state.total > 0 ? broken() : null) }],
  ['a view that cannot be sent (BigInt)', { viewFor: (state) => (state.total > 0 ? { big: 1n } : {}) as never }],
  ['a view that cannot be sent (cycle)', { viewFor: (state) => (state.total > 0 ? cycle : {}) as never }],
  ['a view that is undefined', { viewFor: (state) => (state.total > 0 ? undefined : {}) as never }],
  ['an outcome with winners that are not seats', { outcome: (state) => (state.total > 0 ? { winners: ['bob' as SeatId] } : null) }],
  ['viewFor', { viewFor: (state, seat) => (state.total > 0 ? broken() : counter.viewFor(state, seat)) }],
  [
    'a deadline without a time',
    { deadline: (state) => (state.total > 0 ? { id: 'x', at: NaN } : counter.deadline(state)) },
  ],
])('an exception in %s ends the match', (_, parts) => {
  const { match, alice, act, logged } = start(parts);
  const before = match.viewFor(alice)!.view;
  expect(act(alice, { add: 1 })).toBe('internal');
  expect(match.info()).toMatchObject({ status: 'failed', winners: [] });
  const ids = { room: 'BCDFGH', match: match.id, game: 'counter' };
  expect(logged()).toEqual([
    expect.objectContaining({ event: 'match started', players: 2, ...ids }),
    expect.objectContaining({ event: 'match failed', error: expect.any(String), ...ids }),
    expect.objectContaining({ event: 'match ended', status: 'failed', ...ids }),
  ]);
  // Nobody sees a half-finished change.
  expect(match.viewFor(alice)!.view).toEqual(before);
  expect(vi.getTimerCount()).toBe(0);
});

test.each<[string, Partial<typeof counter>]>([
  ['onDeadline', { onDeadline: broken }],
  ['a deadline that stays', { onDeadline: (_ctx, state) => state }],
])('an exception in %s ends the match', (_, parts) => {
  const { match, onDeadline } = start(parts);
  vi.advanceTimersByTime(TURN_MS);
  expect(match.info().status).toBe('failed');
  expect(onDeadline).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

test('an exception in setup or onSeatStatus ends the match', () => {
  const { match, alice } = start({ setup: broken });
  expect(match.info().status).toBe('failed');
  expect(match.viewFor(alice)).toBeNull();
  const other = start({ onSeatStatus: broken });
  other.match.setStatus(other.alice, 'offline');
  expect(other.match.info().status).toBe('failed');
});

test('seats are numbered in the order of the players', () => {
  const { match, alice, bob } = start();
  const seats = match.info().seats.map(({ id, player }) => [id, player.playerId]);
  expect(seats).toEqual<[SeatId, string][]>([
    ['seat-1', alice],
    ['seat-2', bob],
  ]);
});
