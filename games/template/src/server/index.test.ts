import type { SeatId } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkBots, checkGame } from '@hub/game-testkit';
import { expect, test } from 'vitest';
import { MAX_MISSED_TURNS } from '../view';
import { game, TURN_MS, type State } from './index';

const A: SeatId = 'seat-1';
const B: SeatId = 'seat-2';
const C: SeatId = 'seat-3';

const ctx = (now = 0) => ({ now, rng: seededRng('template') });
const start = (): State => ({ ...game.setup(ctx(), [A, B, C], { highest: 20 }), secret: 7 });

function guess(state: State, seat: SeatId, number: number): State {
  const result = game.applyAction(ctx(), state, seat, { guess: number });
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

/** The numbers that fit all hints so far. */
function possible({ highest, guesses }: State): number[] {
  const fits = (secret: number) =>
    guesses.every(({ number, hint }) =>
      hint === 'here' ? secret === number : hint === 'higher' ? secret > number : secret < number,
    );
  return Array.from({ length: highest }, (_, i) => i + 1).filter(fits);
}

test('keeps to the contract', () => {
  checkGame(game, {
    act(state, _seat, rng) {
      const numbers = possible(state);
      // Now and then a number that may be too high.
      return { guess: rng.int(5) ? numbers[rng.int(numbers.length)]! : 100 };
    },
    secrets(state, rng) {
      if (state.winner) return [];
      const others = possible(state).filter((number) => number !== state.secret);
      if (others.length === 0) return [];
      return [{ knownBy: [], state: { ...state, secret: others[rng.int(others.length)]! } }];
    },
  });
});

test('players take turns and get hints until one finds the number', () => {
  let state = guess(guess(start(), A, 3), B, 12);
  expect(game.viewFor(state, C)).toMatchObject({
    guesses: [
      { by: A, number: 3, hint: 'higher' },
      { by: B, number: 12, hint: 'lower' },
    ],
    turn: C,
  });
  expect(game.outcome(state)).toBeNull();
  state = guess(state, C, 7);
  expect(game.outcome(state)).toEqual({ winners: [C] });
  expect(() => guess(state, A, 7)).toThrow('The match is over.');
});

test('what is not allowed', () => {
  expect(() => guess(start(), B, 7)).toThrow('It is not your turn.');
  expect(() => guess(start(), A, 21)).toThrow('That number is too high.');
  expect(() => guess(guess(start(), A, 3), B, 3)).toThrow('That number was already tried.');
});

test.each([{}, { guess: 0 }, { guess: 1.5 }, { guess: '7' }, { guess: 7, seat: B }, null])(
  'the schema refuses %j',
  (action) => {
    expect(game.actionSchema.safeParse(action).success).toBe(false);
  },
);

test('a player who waits too long misses the turn', () => {
  const state = game.onDeadline(ctx(TURN_MS), start(), 'turn-1');
  expect(state.turn).toBe(B);
  expect(game.deadline(state)).toEqual({ id: 'turn-2', at: 2 * TURN_MS });
});

test('a player who misses too many turns in a row is out', () => {
  let state = start();
  for (let round = 1; round < MAX_MISSED_TURNS; round++) {
    state = game.onDeadline(ctx(), state, '');
    state = guess(guess(state, B, 10 + round), C, 15 + round);
  }
  expect(game.viewFor(state, B).players[0]).toEqual({ seat: A, missed: MAX_MISSED_TURNS - 1 });
  const out = game.onDeadline(ctx(), state, '');
  expect(out.players.map(({ seat }) => seat)).toEqual([B, C]);
  expect(out.turn).toBe(B);

  // A guess starts the count again.
  expect(guess(state, A, 3).players[0]).toEqual({ seat: A, missed: 0 });
});

test('a match that everyone forgot ends', () => {
  let state = start();
  for (let i = 0; i < 3 * MAX_MISSED_TURNS && !state.winner; i++) {
    state = game.onDeadline(ctx(), state, '');
  }
  expect(game.outcome(state)).toEqual({ winners: [C] });
});

test('the last player left wins', () => {
  let state = game.onSeatStatus(ctx(), start(), A, 'left');
  expect(state.turn).toBe(B);
  state = game.onSeatStatus(ctx(), state, C, 'left');
  expect(game.outcome(state)).toEqual({ winners: [B] });
});

test('bots play matches to the end, and are never refused', () => {
  checkBots(game);
});
