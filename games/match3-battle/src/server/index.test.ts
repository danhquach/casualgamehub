import type { SeatId } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkGame } from '@hub/game-testkit';
import { describe, expect, test } from 'vitest';
import { CELLS, isFrozen, neighboursOf, SIZE, swapProblem, type Board } from '../board';
import { manifest } from '../manifest';
import { EARLY_MS, MAX_SHIELD, STEP_MS, type Action, type PlayerView } from '../view';
import { game, iceOf, READY_MS, strengthOf, type State } from './index';
import { freeze, MAX_STEPS } from './play';

const A: SeatId = 'seat-1';
const B: SeatId = 'seat-2';
const CONFIG = { health: 150, minutes: 3 } as const;
const END = READY_MS + 3 * 60_000;

const ctx = (now = READY_MS, seed = 'gems') => ({ now, rng: seededRng(seed) });
const start = (): State => game.onDeadline(ctx(), game.setup(ctx(0), [A, B], CONFIG), 'ready');
const swap = (from: number, to: number): Action => ({ type: 'swap', from, to });

function swapsOf(board: Board): Action[] {
  return board.flatMap((_, cell) =>
    neighboursOf(cell)
      .filter((other) => swapProblem(board, cell, other) === null)
      .map((other) => swap(cell, other)),
  );
}

function act(state: State, seat: SeatId, action: Action, now = READY_MS): State {
  const result = game.applyAction(ctx(now), state, seat, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}
const refusal = (state: State, seat: SeatId, action: Action, now = READY_MS) => {
  const result = game.applyAction(ctx(now), state, seat, action);
  return result.ok ? null : result.reason;
};

const MIDDLE = 1;
/** A board where `LINE_SWAP` makes a line of one kind in the first row. */
function boardFor(kind: number, count: 3 | 4 | 5): number[] {
  const board = Array.from({ length: CELLS }, (_, cell) => {
    return (2 * Math.floor(cell / SIZE) + (cell % SIZE)) % 6;
  });
  board.fill(kind, 0, count);
  // The gem after the line is another one, and the one in the middle comes from below.
  board[count] = (kind + 2) % 6;
  board[MIDDLE] = (kind + 1) % 6;
  board[MIDDLE + SIZE] = kind;
  return board;
}
const LINE_SWAP = swap(MIDDLE, MIDDLE + SIZE);

const withPlayers = (state: State, a: Partial<PlayerView>, b: Partial<PlayerView> = {}): State => ({
  ...state,
  players: [
    { ...state.players[0], ...a },
    { ...state.players[1], ...b },
  ],
});

test('keeps to the contract', () => {
  checkGame(game, {
    act(state, seat, rng) {
      const { board } = state.players.find((player) => player.seat === seat)!;
      const swaps = swapsOf(board);
      if (rng.int(8) === 0) return swap(rng.int(CELLS), rng.int(CELLS));
      return swaps[rng.int(swaps.length)]!;
    },
    // Everyone sees both boards, and nobody knows the next gems: they do not exist yet.
    secrets: null,
  });
});

test('the numbers are the ones in docs/MATCH3_BATTLE.md', () => {
  const numbers = { STEP_MS, READY_MS, EARLY_MS, MAX_STEPS, MAX_SHIELD };
  expect(numbers).toEqual({
    STEP_MS: 450,
    READY_MS: 3000,
    EARLY_MS: 150,
    MAX_STEPS: 12,
    MAX_SHIELD: 30,
  });
  const { health, minutes } = manifest.settings;
  expect([health.default, minutes.default]).toEqual([100, 3]);
  expect(health.options.map(({ value }) => value)).toEqual([100, 150, 200]);
  expect(minutes.options.map(({ value }) => value)).toEqual([2, 3, 5]);
});

test('the state has nothing that players do not see', () => {
  let state = start();
  state = act(state, A, swapsOf(state.players[0].board)[0]!);
  const { config, players, ...rest } = state;
  expect(Object.keys(rest).sort()).toEqual(['end', 'endsAt', 'phase', 'winner']);
  expect(config).toEqual(CONFIG);
  for (const viewer of [A, B, 'spectator'] as const) {
    expect(game.viewFor(state, viewer).players).toEqual(players);
  }
});

describe('time', () => {
  test('nobody can swap before the start', () => {
    const state = game.setup(ctx(0), [A, B], CONFIG);
    expect(game.deadline(state)).toEqual({ id: 'ready', at: READY_MS });
    expect(refusal(state, A, swapsOf(state.players[0].board)[0]!)).toContain('not started');
    const running = game.onDeadline(ctx(READY_MS + 500), state, 'ready');
    expect(game.deadline(running)).toEqual({ id: 'playing', at: END });
  });

  test('a player has to wait for the steps of the own move only', () => {
    let state = start();
    const [action] = swapsOf(state.players[0].board);
    state = act(state, A, action!, 10_000);
    const [me, other] = state.players;
    expect(me.readyAt).toBe(10_000 + me.move!.steps.length * STEP_MS);
    const [next] = swapsOf(me.board);
    expect(refusal(state, A, next!, me.readyAt - EARLY_MS - 1)).toContain('still falling');
    expect(refusal(state, A, next!, me.readyAt - EARLY_MS)).toBeNull();
    expect(refusal(state, B, swapsOf(other.board)[0]!, 10_000)).toBeNull();
  });

  test('swaps that come early do not add up', () => {
    let state = start();
    let steps = 0;
    for (let i = 0; i < 10; i++) {
      const [me] = state.players;
      const now = Math.max(READY_MS, me.readyAt - EARLY_MS);
      state = act(withPlayers(state, {}, { health: 150 }), A, swapsOf(me.board)[0]!, now);
      steps += state.players[0].move!.steps.length;
    }
    expect(state.players[0].readyAt).toBe(READY_MS + steps * STEP_MS);
  });

  test('nothing counts after the time limit, also if the deadline is late', () => {
    const state = start();
    const [action] = swapsOf(state.players[0].board);
    expect(refusal(state, A, action!, END)).toContain('time is up');
    expect(refusal(state, A, action!, END - 1)).toBeNull();
  });

  test.each([
    [{ health: 51 }, { health: 50, damage: 99 }, A, 'time'],
    [{ health: 50 }, { health: 51 }, B, 'time'],
    [{ damage: 8 }, { damage: 9 }, B, 'damage'],
    [{ damage: 9, shield: 0 }, { damage: 8, shield: 30 }, A, 'damage'],
    [{ damage: 9, shield: 0 }, { damage: 9, shield: 30 }, null, 'draw'],
  ] as const)('at the end, %j against %j', (a, b, winner, end) => {
    const over = game.onDeadline(ctx(END), withPlayers(start(), a, b), 'playing');
    expect(over).toMatchObject({ phase: 'over', winner, end });
    expect(game.outcome(over)).toEqual({ winners: winner ? [winner] : [] });
    expect(game.deadline(over)).toBeNull();
    expect(game.viewFor(over, A).endsAt).toBeNull();
    expect(refusal(over, A, swap(0, 1))).toContain('over');
  });
});

describe('strength', () => {
  test('goes up with the group and the step', () => {
    expect([3, 4, 5, 6, 9].map((gems) => strengthOf(gems, 0))).toEqual([3, 6, 10, 13, 22]);
    expect([0, 1, 2, 3, 4, 11].map((step) => strengthOf(3, step))).toEqual([3, 5, 7, 9, 9, 9]);
    expect([3, 4, 5, 6].map(iceOf)).toEqual([0, 2, 4, 4]);
  });

  /** Only moves with a single step, so the numbers are known. */
  function oneStep(kind: number, count: 3 | 4 | 5, a: Partial<PlayerView>, b = {}): State {
    const state = withPlayers(start(), { ...a, board: boardFor(kind, count) }, b);
    for (let seed = 0; ; seed++) {
      const result = game.applyAction(ctx(READY_MS, `${seed}`), state, A, LINE_SWAP);
      if (!result.ok) throw new Error(result.reason);
      if (result.state.players[0].move!.steps.length === 1) return result.state;
    }
  }

  test.each([0, 1, 2, 3])('gems of kind %i hurt the opponent', (kind) => {
    const [me, other] = oneStep(kind, 3, {}).players;
    expect(me).toMatchObject({ health: 150, shield: 0, damage: 3 });
    const expected = { id: 1, damage: 3, blocked: 0, health: 0, shield: 0, frozen: 0 };
    expect(me.move).toMatchObject(expected);
    expect(other).toMatchObject({ health: 147, damage: 0, move: null });
  });

  test('the shield is hit first and does not count as damage', () => {
    const [me, other] = oneStep(0, 5, {}, { shield: 4 }).players;
    expect(other).toMatchObject({ health: 144, shield: 0 });
    expect(me).toMatchObject({ damage: 6, move: { damage: 6, blocked: 4, frozen: 4 } });
    expect(other.board.filter(isFrozen)).toHaveLength(4);
    expect(oneStep(0, 3, {}, { shield: 4 }).players[1]).toMatchObject({ health: 150, shield: 1 });
  });

  test('only gems that could be frozen are counted', () => {
    const board = freeze(start().players[1].board, CELLS, seededRng('ice'));
    const [me, other] = oneStep(0, 5, {}, { board }).players;
    expect(me.move!.frozen).toBe(0);
    expect(other.board).toEqual(board);
  });

  test('hearts and shields have a limit', () => {
    expect(oneStep(4, 4, { health: 100 }).players[0]).toMatchObject({ health: 106 });
    const full = oneStep(4, 4, { health: 148 }).players;
    expect(full[0]).toMatchObject({ health: 150, move: { health: 2, damage: 0, frozen: 2 } });
    expect(full[1].board.filter(isFrozen)).toHaveLength(2);
    expect(oneStep(5, 4, { shield: 5 }).players[0]).toMatchObject({ shield: 11 });
    expect(oneStep(5, 4, { shield: 28 }).players[0]).toMatchObject({ shield: MAX_SHIELD });
  });

  test('who has no health left loses at once', () => {
    const over = oneStep(0, 3, {}, { health: 2 });
    expect(over).toMatchObject({ phase: 'over', winner: A, end: 'health' });
    expect(over.players[1].health).toBe(0);
    expect(over.players[0].damage).toBe(2);
    expect(oneStep(0, 3, {}, { health: 4 }).phase).toBe('playing');
  });
});

describe('both at the same time', () => {
  test('the first action that arrives counts completely, then the other one', () => {
    const weak = { health: 1, board: boardFor(0, 3) };
    const state = withPlayers(start(), weak, weak);
    for (const [first, second] of [[A, B], [B, A]] as const) {
      const over = act(state, first, LINE_SWAP);
      expect(game.outcome(over)).toEqual({ winners: [first] });
      expect(refusal(over, second, LINE_SWAP)).toContain('over');
    }
  });

  test('ice that arrives first makes a swap impossible', () => {
    const state = withPlayers(start(), { board: boardFor(0, 5) });
    for (let seed = 0; ; seed++) {
      const result = game.applyAction(ctx(READY_MS, `${seed}`), state, A, LINE_SWAP);
      if (!result.ok) throw new Error(result.reason);
      const { board } = state.players[1];
      const after = result.state.players[1].board;
      const frozen = swapsOf(board).find(({ from }) => isFrozen(after[from]!));
      if (!frozen) continue;
      expect(refusal(state, B, frozen)).toBeNull();
      expect(refusal(result.state, B, frozen)).toContain('frozen');
      return;
    }
  });

  test('a move does not change the gems of the opponent, only the ice', () => {
    let state = start();
    while (state.phase === 'playing') {
      const [me, other] = state.players;
      const next = act(state, A, swapsOf(me.board)[0]!, me.readyAt);
      const kinds = (board: Board) => board.map((gem) => gem % 6);
      expect(kinds(next.players[1].board)).toEqual(kinds(other.board));
      expect(next.players[1].move).toBe(other.move);
      state = next;
    }
    expect(state.winner).toBe(A);
  });
});

test('who leaves loses, and offline players can come back', () => {
  const state = start();
  expect(game.onSeatStatus(ctx(), state, A, 'offline')).toBe(state);
  const over = game.onSeatStatus(ctx(), state, A, 'left');
  expect(over).toMatchObject({ phase: 'over', winner: B, end: 'left' });
  expect(game.onSeatStatus(ctx(), over, B, 'left')).toBe(over);
  const early = game.onSeatStatus(ctx(0), game.setup(ctx(0), [A, B], CONFIG), B, 'left');
  expect(early.winner).toBe(A);
});

test('a swap that is not possible is refused', () => {
  const state = start();
  expect(refusal(state, A, swap(0, 63))).toContain('next to each other');
});

test.each([
  null,
  {},
  { type: 'swap', from: 0 },
  { type: 'swap', from: -1, to: 0 },
  { type: 'swap', from: 63, to: 64 },
  { type: 'swap', from: 0.5, to: 1 },
  { type: 'swap', from: '0', to: 1 },
  { type: 'swap', from: 0, to: NaN },
  { type: 'swap', from: 0, to: 1, seat: 'seat-2' },
  { type: 'swap', from: [0], to: 1 },
  { type: '__proto__', from: 0, to: 1 },
  JSON.parse('{"type":"swap","from":0,"to":1,"__proto__":{"to":2}}'),
])('the schema refuses %j', (action) => {
  expect(game.actionSchema.safeParse(action).success).toBe(false);
});
