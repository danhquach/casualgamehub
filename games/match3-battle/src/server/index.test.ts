import type { SeatId } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkBots, checkGame } from '@hub/game-testkit';
import { describe, expect, test } from 'vitest';
import { CELLS, isFrozen, KINDS, neighboursOf, SIZE, swapProblem, type Board } from '../board';
import { manifest } from '../manifest';
import {
  chargeOf,
  EARLY_MS,
  FULL_CHARGE,
  MAX_DEFENCE,
  SKILLS,
  STEP_MS,
  type Action,
  type PlayerView,
  type Swap,
} from '../view';
import { game, READY_MS, type State } from './index';
import { freeze, MAX_STEPS } from './play';

const A: SeatId = 'seat-1';
const B: SeatId = 'seat-2';
const CONFIG = { health: 150, minutes: 3 } as const;
const END = READY_MS + 3 * 60_000;

const ctx = (now = READY_MS, seed = 'gems') => ({ now, rng: seededRng(seed) });
const ready = (is = true): Action => ({ type: 'ready', ready: is });
/** Nobody is ready yet. */
const setup = (): State => game.setup(ctx(0), [A, B], CONFIG);
/** Both are ready at 0, and the countdown runs. */
const countdown = (): State => act(act(setup(), A, ready(), 0), B, ready(), 0);
const start = (): State => game.onDeadline(ctx(), countdown(), 'ready');
const swap = (from: number, to: number): Swap => ({ type: 'swap', from, to });

function swapsOf(board: Board): Swap[] {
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
    return (2 * Math.floor(cell / SIZE) + (cell % SIZE)) % KINDS.length;
  });
  board.fill(kind, 0, count);
  // The gem after the line is another one, and the one in the middle comes from below.
  board[count] = (kind + 2) % KINDS.length;
  board[MIDDLE] = (kind + 1) % KINDS.length;
  board[MIDDLE + SIZE] = kind;
  return board;
}
const LINE_SWAP = swap(MIDDLE, MIDDLE + SIZE);
const FIRE = 0;
const METAL = 1;
const ICE = 2;
const EARTH = 3;
const WOOD = 4;
/** Every skill is used with the next line. */
const READY = KINDS.map(() => FULL_CHARGE - 1);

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
      if (state.phase === 'waiting') return rng.int(6) ? ready(rng.int(4) > 0) : swap(0, 1);
      if (rng.int(20) === 0) return ready(false);
      const swaps = swapsOf(board);
      if (rng.int(8) === 0) return swap(rng.int(CELLS), rng.int(CELLS));
      return swaps[rng.int(swaps.length)]!;
    },
    // Everyone sees both boards, and nobody knows the next gems: they do not exist yet.
    secrets: null,
  });
});

test('the numbers are the ones in docs/MATCH3_BATTLE.md', () => {
  const numbers = { STEP_MS, READY_MS, EARLY_MS, MAX_STEPS, FULL_CHARGE, MAX_DEFENCE };
  expect(numbers).toEqual({
    STEP_MS: 450,
    READY_MS: 3000,
    EARLY_MS: 150,
    MAX_STEPS: 12,
    FULL_CHARGE: 10,
    MAX_DEFENCE: 30,
  });
  expect(SKILLS).toEqual({
    fire: { damage: 16 },
    metal: { damage: 12, pierces: true },
    ice: { damage: 10, freezes: 3 },
    earth: { defence: 12 },
    wood: { health: 12 },
  });
  const { health, minutes } = manifest.settings;
  expect([health.default, minutes.default]).toEqual([150, 3]);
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

describe('getting ready', () => {
  test('without both players, nothing starts and there are no gems to look at', () => {
    for (const state of [setup(), act(setup(), B, ready())]) {
      expect(state.phase).toBe('waiting');
      expect(game.deadline(state)).toBeNull();
      expect(refusal(state, A, swap(0, 1))).toContain('not started');
      for (const viewer of [A, B, 'spectator'] as const) {
        const { players, endsAt } = game.viewFor(state, viewer);
        expect(players.map(({ board }) => board)).toEqual([[], []]);
        expect(endsAt).toBeNull();
      }
    }
    const one = game.viewFor(act(setup(), B, ready()), 'spectator');
    expect(one.players.map((player) => player.ready)).toEqual([false, true]);
  });

  test('the countdown starts when the second one is ready, whoever that is', () => {
    for (const [first, second] of [[A, B], [B, A]] as const) {
      const state = act(act(setup(), first, ready(), 1000), second, ready(), 90_000);
      expect(state.phase).toBe('ready');
      expect(game.deadline(state)).toEqual({ id: 'ready', at: 90_000 + READY_MS });
      for (const { board, readyAt } of state.players) {
        expect(board).toHaveLength(CELLS);
        expect(readyAt).toBe(90_000 + READY_MS);
      }
      const running = game.onDeadline(ctx(90_000 + READY_MS), state, 'ready');
      // The time of the match did not run before.
      expect(game.deadline(running)!.at).toBe(90_000 + END);
    }
  });

  test('can be taken back until then, and not later', () => {
    const back = act(act(setup(), A, ready()), A, ready(false));
    expect(back.players[0].ready).toBe(false);
    expect(act(back, B, ready()).phase).toBe('waiting');
    expect(refusal(countdown(), A, ready(false), 0)).toContain('starting already');
    expect(refusal(start(), A, ready(false))).toContain('starting already');
  });

  test('saying it twice does not count for the other player', () => {
    expect(act(act(setup(), A, ready()), A, ready()).phase).toBe('waiting');
  });

  test('stays when a player goes offline, and who leaves loses', () => {
    const state = act(setup(), A, ready());
    expect(game.onSeatStatus(ctx(), state, A, 'offline')).toBe(state);
    const over = game.onSeatStatus(ctx(), state, B, 'left');
    expect(over).toMatchObject({ phase: 'over', winner: A, end: 'left' });
    expect(game.deadline(over)).toBeNull();
    expect(refusal(over, A, ready(false))).toContain('over');
  });
});

describe('time', () => {
  test('nobody can swap before the start', () => {
    const state = countdown();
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
    [{ damage: 9, defence: 0 }, { damage: 8, defence: 30 }, A, 'damage'],
    [{ damage: 9, defence: 0 }, { damage: 9, defence: 30 }, null, 'draw'],
  ] as const)('at the end, %j against %j', (a, b, winner, end) => {
    const over = game.onDeadline(ctx(END), withPlayers(start(), a, b), 'playing');
    expect(over).toMatchObject({ phase: 'over', winner, end });
    expect(game.outcome(over)).toEqual({ winners: winner ? [winner] : [] });
    expect(game.deadline(over)).toBeNull();
    expect(game.viewFor(over, A).endsAt).toBeNull();
    expect(refusal(over, A, swap(0, 1))).toContain('over');
  });
});

describe('skills', () => {
  test('bigger lines and later steps charge more', () => {
    expect([3, 4, 5, 6, 9].map((gems) => chargeOf(gems, 0))).toEqual([3, 5, 8, 11, 20]);
    expect([0, 1, 2, 3, 4, 11].map((step) => chargeOf(3, step))).toEqual([3, 4, 5, 6, 6, 6]);
  });

  /** Only moves with a single step, so the numbers are known. */
  function oneStep(kind: number, count: 3 | 4 | 5, a: Partial<PlayerView> = {}, b = {}): State {
    return singleStep(withPlayers(start(), { ...a, board: boardFor(kind, count) }, b));
  }
  function singleStep(state: State): State {
    for (let seed = 0; ; seed++) {
      const result = game.applyAction(ctx(READY_MS, `${seed}`), state, A, LINE_SWAP);
      if (!result.ok) throw new Error(result.reason);
      if (result.state.players[0].move!.steps.length === 1) return result.state;
    }
  }
  const NOTHING = { damage: 0, blocked: 0, frozen: 0, defence: 0, health: 0 };

  test.each(KINDS.map((_, kind) => kind))('a line of kind %i only charges its skill', (kind) => {
    const before = start().players[1];
    const [me, other] = oneStep(kind, 4).players;
    expect(me).toMatchObject({ health: 150, defence: 0, damage: 0, move: { skills: [] } });
    expect(me.charge).toEqual(KINDS.map((_, i) => (i === kind ? 5 : 0)));
    expect(other).toEqual(before);
  });

  test('a full skill is used by itself, and the rest of the charge stays', () => {
    const [me, other] = oneStep(FIRE, 5, { charge: [7, 9, 9, 9, 9] }).players;
    expect(me.charge).toEqual([5, 9, 9, 9, 9]);
    expect(me.move!.skills).toEqual([{ ...NOTHING, kind: 'fire', damage: 16 }]);
    expect(me.damage).toBe(16);
    expect(other.health).toBe(134);
    expect(oneStep(FIRE, 3, { charge: [7, 0, 0, 0, 0] }).players[0].charge[FIRE]).toBe(0);
    expect(oneStep(FIRE, 3, { charge: [6, 0, 0, 0, 0] }).players[0].charge[FIRE]).toBe(9);
  });

  test('defence takes damage first, but not from metal', () => {
    const fire = oneStep(FIRE, 3, { charge: READY }, { defence: 4 }).players;
    expect(fire[1]).toMatchObject({ health: 138, defence: 0 });
    expect(fire[0].damage).toBe(12);
    expect(fire[0].move!.skills).toEqual([{ ...NOTHING, kind: 'fire', damage: 12, blocked: 4 }]);
    const blocked = oneStep(FIRE, 3, { charge: READY }, { defence: 30 }).players;
    expect(blocked[1]).toMatchObject({ health: 150, defence: 14 });
    const metal = oneStep(METAL, 3, { charge: READY }, { defence: 30 }).players;
    expect(metal[1]).toMatchObject({ health: 138, defence: 30 });
    expect(metal[0].move!.skills).toEqual([{ ...NOTHING, kind: 'metal', damage: 12 }]);
  });

  test('the ice skill freezes gems, and counts only those that were not frozen', () => {
    const [me, other] = oneStep(ICE, 3, { charge: READY }).players;
    expect(me.move!.skills).toEqual([{ ...NOTHING, kind: 'ice', damage: 10, frozen: 3 }]);
    expect(other.board.filter(isFrozen)).toHaveLength(3);
    const board = freeze(start().players[1].board, CELLS, seededRng('ice'));
    const full = oneStep(ICE, 3, { charge: READY }, { board }).players;
    expect(full[0].move!.skills[0]!.frozen).toBe(0);
    expect(full[1].board).toEqual(board);
  });

  test('earth and wood are for the player, up to a limit', () => {
    const earth = (defence: number) => oneStep(EARTH, 3, { charge: READY, defence }).players;
    expect(earth(5)[0]).toMatchObject({ defence: 17, health: 150 });
    expect(earth(28)[0].defence).toBe(MAX_DEFENCE);
    expect(earth(28)[0].move!.skills).toEqual([{ ...NOTHING, kind: 'earth', defence: 2 }]);
    expect(earth(5)[1]).toEqual(start().players[1]);
    const wood = (health: number) => oneStep(WOOD, 3, { charge: READY, health }).players[0];
    expect(wood(100)).toMatchObject({ health: 112, defence: 0 });
    expect(wood(148).health).toBe(150);
    expect(wood(148).move!.skills).toEqual([{ ...NOTHING, kind: 'wood', health: 2 }]);
  });

  /** The same swap also makes a line of fire, below the one of wood. */
  function bothLines(a: Partial<PlayerView>, b: Partial<PlayerView> = {}) {
    const board = boardFor(WOOD, 3);
    for (const cell of [MIDDLE, SIZE, SIZE + 2]) board[cell] = FIRE;
    board[SIZE + 3] = ICE;
    return singleStep(withPlayers(start(), { ...a, board }, b));
  }
  const kindsUsed = ({ players }: State) => players[0].move!.skills.map(({ kind }) => kind);

  test('skills that are full at the same time are used in the order of the elements', () => {
    const state = bothLines({ charge: READY, health: 100 });
    expect(kindsUsed(state)).toEqual(['fire', 'wood']);
    expect(state.players[0]).toMatchObject({ health: 112, charge: [2, 9, 9, 9, 2] });
    expect(state.players[1].health).toBe(134);
  });

  test('a skill is used twice with enough charge', () => {
    // As after a long combo.
    const state = oneStep(FIRE, 3, { charge: [18, 0, 0, 0, 0] });
    expect(kindsUsed(state)).toEqual(['fire', 'fire']);
    expect(state.players[0].charge[FIRE]).toBe(1);
    expect(state.players[1].health).toBe(118);
  });

  test('after the last hit, no other skill is used', () => {
    const state = bothLines({ charge: READY, health: 100 }, { health: 16 });
    expect(kindsUsed(state)).toEqual(['fire']);
    expect(state).toMatchObject({ phase: 'over', winner: A });
    expect(state.players[0].health).toBe(100);
  });

  test('who has no health left loses at once', () => {
    const over = oneStep(FIRE, 3, { charge: READY }, { health: 16 });
    expect(over).toMatchObject({ phase: 'over', winner: A, end: 'health' });
    expect(over.players[1].health).toBe(0);
    expect(over.players[0].damage).toBe(16);
    expect(oneStep(FIRE, 3, { charge: READY }, { health: 17 }).phase).toBe('playing');
  });
});

describe('both at the same time', () => {
  test('the first action that arrives counts completely, then the other one', () => {
    const weak = { health: 1, board: boardFor(FIRE, 3), charge: READY };
    const state = withPlayers(start(), weak, weak);
    for (const [first, second] of [[A, B], [B, A]] as const) {
      const over = act(state, first, LINE_SWAP);
      expect(game.outcome(over)).toEqual({ winners: [first] });
      expect(refusal(over, second, LINE_SWAP)).toContain('over');
    }
  });

  test('ice that arrives first makes a swap impossible', () => {
    const state = withPlayers(start(), { board: boardFor(ICE, 3), charge: READY });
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
      const kinds = (board: Board) => board.map((gem) => gem % KINDS.length);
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
  const early = game.onSeatStatus(ctx(0), countdown(), B, 'left');
  expect(early.winner).toBe(A);
});

test('a swap that is not possible is refused', () => {
  const state = start();
  expect(refusal(state, A, swap(0, 63))).toContain('next to each other');
});

test.each([
  null,
  {},
  { type: 'ready' },
  { type: 'ready', ready: 1 },
  { type: 'ready', ready: 'true' },
  { type: 'ready', ready: true, seat: 'seat-2' },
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

test('bots play matches to the end, and are never refused', () => {
  checkBots(game);
});
