import { seededRng } from '@hub/game-sdk/rng';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CELLS, FROZEN, groupsOf, neighboursOf, swapped, swapProblem, type Board } from '../board';
import { newBoard, playSwap } from '../server/play';
import { EARLY_MS, STEP_MS, type Move, type PlayerView } from '../view';
import { BoardShow, cellTowards, FLY_MS, SWAP_MS, type Shown } from './show';

beforeEach(() => void vi.useFakeTimers({ now: 0 }));
afterEach(() => void vi.useRealTimers());

const rng = seededRng('show');
const start = (): PlayerView => {
  const board = newBoard(rng);
  const numbers = { health: 1, defence: 0, charge: [0, 0, 0, 0, 0], damage: 0 };
  return { seat: 'seat-1', ready: true, ...numbers, board, readyAt: 0, move: null };
};

/** The player after a move that the server got at this time. */
function moved(player: PlayerView, from: number, to: number, at: number): PlayerView {
  const { steps, board, replaced } = playSwap(player.board, from, to, rng);
  const move: Move = { id: (player.move?.id ?? 0) + 1, from, to, steps, replaced, skills: [] };
  return { ...player, board, move, readyAt: at + steps.length * STEP_MS };
}

/** A swap that makes a line, with at least this many steps. */
function someMove(player: PlayerView, minSteps = 1, at = 0): [PlayerView, number, number] {
  for (;;) {
    const from = rng.int(CELLS);
    const [to] = neighboursOf(from).filter((cell) => !swapProblem(player.board, from, cell));
    if (to === undefined) continue;
    const next = moved(player, from, to, at);
    if (next.move!.steps.length >= minSteps && !next.move!.replaced) return [next, from, to];
  }
}

function open(player: PlayerView, still = false) {
  const show = new BoardShow(player, () => Date.now(), () => still);
  /** Everything that was on the screen, with the time. */
  const seen: (Shown & { at: number })[] = [];
  show.subscribe(() => seen.push({ ...show.get(), at: Date.now() }));
  show.begin();
  return { show, seen };
}
const boardOf = ({ gems }: Shown): Board => gems.map(({ gem }) => gem);
/** Lets time pass, and everything that waits for it. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test('an own swap shows at once, and the first line goes before the answer', async () => {
  const player = start();
  const { show } = open(player);
  await pass(0);
  expect(show.get().busy).toBe(false);
  const [, from, to] = someMove(player);
  void show.swap(from, to);
  const after = swapped(player.board, from, to);
  expect(boardOf(show.get())).toEqual(after);
  expect(show.get().busy).toBe(true);
  await pass(SWAP_MS);
  const cells = groupsOf(after).flatMap((group) => group.cells);
  expect(show.get().clearing).toEqual(cells);
});

test('shows every step, and ends on the board of the server when it is time', async () => {
  for (const delay of [0, 75, 150, 400]) {
    vi.setSystemTime(0);
    const player = start();
    const { show, seen } = open(player);
    await pass(0);
    // The server gets it after half of the way, and its answer needs the other half.
    const [next, from, to] = someMove(player, 3, delay / 2);
    void show.swap(from, to);
    await pass(delay);
    show.update(next);
    await pass(10_000);
    const boards = seen.map((shown) => boardOf(shown).join());
    for (const step of next.move!.steps) expect(boards).toContain(step.board.join());
    expect(boardOf(show.get())).toEqual(next.board);
    const end = seen.find(({ busy, at }) => !busy && at > 0)!;
    // Not before the server would accept it, and hardly later.
    expect(end.at).toBeGreaterThanOrEqual(next.readyAt - EARLY_MS);
    expect(end.at).toBeLessThanOrEqual(next.readyAt + 50);
  }
});

test('gems keep their id while they fall', async () => {
  const player = start();
  const { show, seen } = open(player);
  await pass(0);
  const [next, from, to] = someMove(player, 2);
  void show.swap(from, to);
  show.update(next);
  await pass(10_000);
  const kinds = new Map<number, number>();
  for (const { gems } of seen) {
    expect(new Set(gems.map(({ id }) => id)).size).toBe(CELLS);
    for (const { id, gem } of gems) {
      expect(kinds.get(id) ?? gem % FROZEN).toBe(gem % FROZEN);
      kinds.set(id, gem % FROZEN);
    }
  }
  const cleared = next.move!.steps.flatMap((step) => step.cleared).length;
  expect(kinds.size).toBe(CELLS + cleared);
});

test('gems that stay on the board keep their id without movement, too', async () => {
  for (const own of [true, false]) {
    const player = start();
    const { show } = open(player, true);
    await pass(0);
    const before = new Set(show.get().gems.map(({ id }) => id));
    const [next, from, to] = someMove(player, 2, Date.now());
    if (own) void show.swap(from, to);
    show.update(next);
    expect(boardOf(show.get())).toEqual(next.board);
    const cleared = next.move!.steps.flatMap((step) => step.cleared).length;
    const kept = show.get().gems.filter(({ id }) => before.has(id)).length;
    expect(kept).toBeGreaterThanOrEqual(CELLS - cleared);
  }
});

test('a swap that the server refuses goes back', async () => {
  const player = start();
  for (const delay of [10, SWAP_MS + 10]) {
    const { show } = open(player);
    await pass(0);
    const before = show.get().gems;
    const [, from, to] = someMove(player);
    void show.swap(from, to);
    await pass(delay);
    show.undo();
    expect(show.get()).toMatchObject({ gems: before, clearing: [], busy: true });
    await pass(1000);
    expect(show.get()).toMatchObject({ gems: before, clearing: [], busy: false });
  }
});

test('a swap without a line goes there and back', async () => {
  const player = start();
  const { show } = open(player);
  await pass(0);
  const { gems } = show.get();
  void show.tryOut(0, 1);
  expect(boardOf(show.get())).toEqual(swapped(player.board, 0, 1));
  await pass(1000);
  expect(show.get()).toMatchObject({ gems, busy: false });
});

test('ice shows at once, or after the move that is going on', async () => {
  const player = start();
  const { show } = open(player);
  await pass(0);
  const frozen = (board: Board) => board.with(9, (board[9]! % FROZEN) + FROZEN);
  show.update({ ...player, board: frozen(player.board) });
  expect(boardOf(show.get())).toEqual(frozen(player.board));

  const [next] = someMove(player, 2, Date.now());
  show.update(next);
  await pass(SWAP_MS + 10);
  const iced = { ...next, board: frozen(next.board) };
  show.update(iced);
  expect(boardOf(show.get())).not.toEqual(iced.board);
  await pass(10_000);
  expect(boardOf(show.get())).toEqual(iced.board);
});

test('goes straight to the board after missed moves, a reload, or without movement', async () => {
  const player = start();
  const [first] = someMove(player, 2);
  const second = { ...someMove(first, 2)[0], readyAt: first.readyAt };
  const missed = open(player);
  await pass(0);
  missed.show.update(second);
  expect(boardOf(missed.show.get())).toEqual(second.board);
  expect(missed.show.get().busy).toBe(true);

  const reloaded = open(second);
  expect(boardOf(reloaded.show.get())).toEqual(second.board);
  const still = open(player, true);
  still.show.update(first);
  expect(boardOf(still.show.get())).toEqual(first.board);

  await pass(first.readyAt - EARLY_MS);
  for (const { show } of [missed, reloaded, still]) expect(show.get().busy).toBe(true);
  await pass(EARLY_MS);
  for (const { show } of [missed, reloaded, still]) expect(show.get().busy).toBe(false);
});

test('a move that comes before the last one is over starts from the right board', async () => {
  const player = start();
  const [first] = someMove(player, 3);
  const { show, seen } = open(player);
  await pass(0);
  show.update(first);
  await pass(SWAP_MS + 50);
  const [second, from, to] = someMove(first, 1, Date.now());
  seen.length = 0;
  show.update(second);
  const boards = () => seen.map((shown) => boardOf(shown).join());
  expect(boards()).toContain(swapped(first.board, from, to).join());
  await pass(10_000);
  expect(boardOf(show.get())).toEqual(second.board);
  expect(boards()).not.toContain(first.move!.steps[1]!.board.join());
});

test('nothing goes on after it stopped', async () => {
  const player = start();
  const { show, seen } = open(player);
  await pass(0);
  show.update(someMove(player, 2)[0]);
  show.stop();
  const count = seen.length;
  await pass(10_000);
  expect(seen).toHaveLength(count);
});

test('a swipe goes to the next cell in its direction', () => {
  expect(cellTowards(9, 20, -5)).toBe(10);
  expect(cellTowards(9, -20, 5)).toBe(8);
  expect(cellTowards(9, 3, -20)).toBe(1);
  expect(cellTowards(9, 3, 20)).toBe(17);
  expect([cellTowards(0, -9, 0), cellTowards(7, 9, 0), cellTowards(7, 0, -9)]).toEqual([
    null,
    null,
    null,
  ]);
});

test('charge comes with every step, and skills arrive after the last one', async () => {
  const player = start();
  const { show, seen } = open(player);
  await pass(0);
  const [moved] = someMove(player, 3);
  const next = { ...moved, charge: [1, 2, 3, 4, 5] };
  show.update(next);
  await pass(10_000);
  const bursts = new Map(seen.flatMap(({ burst }) => (burst ? [[burst.id, burst]] : [])));
  expect([...bursts.values()].map(({ combo }) => combo)).toEqual(
    next.move!.steps.map((_, i) => i + 1),
  );
  for (const [i, { cells }] of [...bursts.values()].entries()) {
    expect(cells.map(({ cell }) => cell)).toEqual(next.move!.steps[i]!.cleared);
  }
  const before = seen.filter(({ done, burst }) => burst && !done);
  // Charge only goes up, until the skills are used.
  const sums = before.map(({ charge }) => charge.reduce((a, b) => a + b));
  expect(sums).toEqual([...sums].sort((a, b) => a - b));
  expect(sums.at(-1)).toBeGreaterThan(0);
  const used = seen.find(({ done }) => done)!;
  expect(used).toMatchObject({ landed: null, charge: next.charge });
  const landed = seen.find((shown) => shown.landed)!;
  expect(landed.at - used.at).toBe(FLY_MS);
});

test('an own swap shows its first burst once', async () => {
  const player = start();
  const { show, seen } = open(player);
  await pass(0);
  const [next, from, to] = someMove(player, 1, 200);
  void show.swap(from, to);
  await pass(400);
  show.update(next);
  await pass(10_000);
  expect(Math.max(...seen.map(({ burst }) => burst?.id ?? 0))).toBe(next.move!.steps.length);
});

test('without movement, and after a reload, everything has already arrived', async () => {
  const player = start();
  const [next] = someMove(player, 2);
  const { show } = open(player, true);
  await pass(0);
  show.update({ ...next, charge: [9, 9, 9, 9, 9] });
  expect(show.get()).toMatchObject({ landed: next.move, done: next.move, charge: [9, 9, 9, 9, 9] });
  expect(open(next).show.get()).toMatchObject({ landed: next.move, done: next.move, burst: null });
});

test('the skills of a move that comes late still fly', async () => {
  const player = start();
  const { show, seen } = open(player);
  const [next] = someMove(player);
  await pass(next.readyAt + 500);
  show.update(next);
  expect(show.get()).toMatchObject({ done: next.move, landed: null });
  expect(boardOf(show.get())).toEqual(next.board);
  await pass(FLY_MS);
  expect(show.get().landed).toBe(next.move);
  expect(seen.at(-1)!.busy).toBe(false);
});

test('the skills of a move that is cut short still arrive', async () => {
  const player = start();
  const { show, seen } = open(player);
  await pass(0);
  const [first] = someMove(player, 3);
  show.update(first);
  await pass(SWAP_MS + 50);
  const [second] = someMove(first, 1, Date.now());
  show.update(second);
  expect(show.get()).toMatchObject({ done: first.move, landed: null });
  await pass(10_000);
  const landed = [...new Set(seen.map((shown) => shown.landed))];
  expect(landed).toEqual([null, first.move, second.move]);
});
