import type { Rng } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { describe, expect, test } from 'vitest';
import {
  CELLS,
  FROZEN,
  groupsOf,
  hasSwap,
  isFrozen,
  KINDS,
  neighboursOf,
  SIZE,
  swapped,
  swapProblem,
} from '../board';
import { freeze, MAX_STEPS, newBoard, playSwap } from './play';

const at = (row: number, column: number) => row * SIZE + column;

/** No line and no swap: the same kind is always at least three cells away. Then with these gems. */
function boardWith(gems: readonly (readonly [cell: number, gem: number])[]): number[] {
  const board = Array.from({ length: CELLS }, (_, cell) => {
    return (2 * Math.floor(cell / SIZE) + (cell % SIZE)) % KINDS.length;
  });
  for (const [cell, gem] of gems) board[cell] = gem;
  return board;
}
/** Swapping `FROM` and `TO` makes a line of three fire gems in the last row. */
const LINE = [
  [at(7, 0), 0],
  [at(7, 1), 0],
  [at(6, 2), 0],
] as const;
const [FROM, TO] = [at(6, 2), at(7, 2)];
/** Another swap, far away from that. */
const OTHER = [
  [at(3, 5), 4],
  [at(3, 6), 4],
] as const;
/** As rows. "a" to "e" are the kinds 0 to 4 in ice. */
const text = (board: readonly number[]) =>
  Array.from({ length: SIZE }, (_, row) =>
    board
      .slice(row * SIZE, (row + 1) * SIZE)
      .map((gem) => (isFrozen(gem) ? String.fromCharCode(97 + gem - FROZEN) : gem))
      .join(''),
  );
/** New gems come in this order, column by column from the left and top. */
const drawing = (...gems: number[]): Rng => ({ int: () => gems.shift()! });
/** The groups the slow way: join every line of three with those of its kind that share a cell. */
function slowGroups(board: readonly number[]): number[][] {
  const kind = (cell: number) => board[cell]! % FROZEN;
  const groups: Set<number>[] = [];
  for (let cell = 0; cell < CELLS; cell++) {
    for (const step of [1, SIZE]) {
      const line = [cell, cell + step, cell + 2 * step];
      if (step === 1 ? cell % SIZE > SIZE - 3 : line[2]! >= CELLS) continue;
      if (line.every((other) => kind(other) === kind(cell))) groups.push(new Set(line));
    }
  }
  for (let i = 0; i < groups.length; i++) {
    const other = groups.findIndex(
      (group, j) => j > i && [...group].some((cell) => groups[i]!.has(cell)),
    );
    if (other < 0) continue;
    groups[other]!.forEach((cell) => groups[i]!.add(cell));
    groups.splice(other, 1);
    i = -1;
  }
  return groups.map((group) => [...group].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
}

describe('lines', () => {
  test('are the same as the slow way finds, on random boards', () => {
    const rng = seededRng('lines');
    let crossing = 0;
    for (let round = 0; round < 200; round++) {
      // Few kinds, so that there are many lines.
      const kinds = 2 + rng.int(4);
      const board = Array.from({ length: CELLS }, () => rng.int(kinds) + rng.int(2) * FROZEN);
      const groups = groupsOf(board).map(({ cells }) => cells);
      expect(groups.sort((a, b) => a[0]! - b[0]!)).toEqual(slowGroups(board));
      if (groups.some((cells) => cells.length > SIZE)) crossing++;
      for (let cell = 0; cell < CELLS; cell++) {
        for (const other of neighboursOf(cell)) {
          const open = !isFrozen(board[cell]!) && !isFrozen(board[other]!);
          // Lines that were there before do not count for a swap.
          const next = groupsOf(swapped(board, cell, other)).flatMap(({ cells }) => cells);
          const makes = next.includes(cell) || next.includes(other);
          expect(swapProblem(board, cell, other) === null).toBe(open && makes);
        }
      }
    }
    expect(crossing).toBeGreaterThan(20);
  });

  test('that cross are one group', () => {
    const cells = [at(5, 2), at(6, 2), at(7, 1), at(7, 2), at(7, 3)];
    const board = boardWith(cells.map((cell) => [cell, 1]));
    expect(groupsOf(board)).toEqual([{ kind: 'metal', cells }]);
  });

  test('do not go around the edge', () => {
    const board = boardWith([at(2, 6), at(2, 7), at(3, 0)].map((cell) => [cell, 1]));
    expect(groupsOf(board)).toEqual([]);
    expect(neighboursOf(at(0, 7)).sort()).toEqual([at(1, 7), at(0, 6)].sort());
  });

  test('need a swap of neighbours that makes one, without ice', () => {
    const board = boardWith(LINE);
    expect(swapProblem(board, FROM, TO)).toBeNull();
    expect(swapProblem(board, TO, FROM)).toBeNull();
    expect(swapProblem(board, 0, 1)).toContain('no line');
    for (const [from, to] of [[at(0, 7), at(1, 0)], [0, 9], [0, 2], [5, 5]] as const) {
      expect(swapProblem(board, from, to)).toContain('next to each other');
    }
    for (const cell of [FROM, TO]) {
      const frozen = board.with(cell, board[cell]! + FROZEN);
      expect(swapProblem(frozen, FROM, TO)).toContain('frozen');
    }
    // Ice on the others does not matter.
    expect(swapProblem(board.with(at(7, 0), FROZEN), FROM, TO)).toBeNull();
  });
});

test('new boards have no line and at least one swap', () => {
  const rng = seededRng('new');
  for (let round = 0; round < 300; round++) {
    const board = newBoard(rng);
    expect(board).toHaveLength(CELLS);
    expect(board.every((gem) => gem >= 0 && gem < KINDS.length)).toBe(true);
    expect(groupsOf(board)).toEqual([]);
    expect(hasSwap(board)).toBe(true);
  }
});

describe('a move', () => {
  test('clears the line, lets gems fall and fills up from the top', () => {
    const played = playSwap(boardWith([...LINE, ...OTHER]), FROM, TO, drawing(1, 2, 3));
    expect(played.replaced).toBe(false);
    expect(played.groups).toEqual([
      [{ kind: 'fire', cells: [at(7, 0), at(7, 1), at(7, 2)] }],
    ]);
    expect(played.steps).toEqual([
      { cleared: [at(7, 0), at(7, 1), at(7, 2)], board: played.board },
    ]);
    expect(text(played.board)).toEqual([
      '12334012',
      '01201234',
      '23423401',
      '40140443',
      '12312340',
      '34034012',
      '01201234',
      '23123401',
    ]);
  });

  test('goes on while there are new lines', () => {
    const board = boardWith([...LINE, ...OTHER]);
    const { steps, groups } = playSwap(board, FROM, TO, drawing(1, 1, 1, 2, 0, 3));
    expect(steps.map(({ cleared }) => cleared)).toEqual([
      [at(7, 0), at(7, 1), at(7, 2)],
      [at(0, 0), at(0, 1), at(0, 2)],
    ]);
    expect(groups.map(([group]) => group!.kind)).toEqual(['fire', 'metal']);
    expect(text(steps[0]!.board)[0]).toBe('11134012');
    expect(text(steps[1]!.board)[0]).toBe('20334012');
  });

  test('gives a new board if there is no swap left', () => {
    const rng = seededRng('dead');
    const gems = [1, 2, 3];
    const draw: Rng = { int: (max) => gems.shift() ?? rng.int(max) };
    const { steps, board, replaced } = playSwap(boardWith(LINE), FROM, TO, draw);
    expect(replaced).toBe(true);
    expect(hasSwap(steps.at(-1)!.board)).toBe(false);
    expect(hasSwap(board)).toBe(true);
    expect(groupsOf(board)).toEqual([]);
  });

  test('ends, even if new gems always make new lines', () => {
    const played = playSwap(boardWith(LINE), FROM, TO, { int: () => 0 });
    expect(played.steps).toHaveLength(MAX_STEPS);
    expect(played.replaced).toBe(true);
    expect(groupsOf(played.board)).toEqual([]);
  });

  test('melts the ice next to cleared gems, and other ice falls with its gem', () => {
    const board = boardWith([...LINE, ...OTHER]);
    for (const cell of [at(6, 0), at(5, 1), at(7, 3), at(7, 0), at(7, 5)]) board[cell]! += FROZEN;
    const [last] = playSwap(board, FROM, TO, drawing(1, 2, 3)).steps;
    expect(text(last!.board).slice(6)).toEqual(['0b201234', '23123e01']);
  });

  test('from random boards, always ends on a full board that can be played', () => {
    const rng = seededRng('moves');
    const seen = { combos: 0, ice: 0, replaced: 0 };
    let board = newBoard(rng);
    for (let round = 0; round < 2000; round++) {
      board = freeze(board, rng.int(5), rng);
      const swaps = board.flatMap((_, cell) =>
        neighboursOf(cell).flatMap((other) =>
          swapProblem(board, cell, other) === null ? [[cell, other] as const] : [],
        ),
      );
      const [from, to] = swaps[rng.int(swaps.length)]!;
      const played = playSwap(board, from, to, rng);
      let before = swapped(board, from, to);
      for (const [i, step] of played.steps.entries()) {
        const cells = played.groups[i]!.flatMap((group) => group.cells);
        expect(step.cleared).toEqual(cells.sort((a, b) => a - b));
        // In every column, the gems that were not cleared are at the bottom, in the same order.
        for (let column = 0; column < SIZE; column++) {
          const kinds = (gems: readonly number[], skip: readonly number[] = []) =>
            gems
              .filter((_, cell) => cell % SIZE === column && !skip.includes(cell))
              .map((gem) => gem % FROZEN);
          const kept = kinds(before, step.cleared);
          expect(kinds(step.board).slice(SIZE - kept.length)).toEqual(kept);
        }
        before = [...step.board];
      }
      ({ board } = played);
      expect(board).toHaveLength(CELLS);
      expect(board.every((gem) => gem >= 0 && gem < 2 * FROZEN)).toBe(true);
      expect(groupsOf(board)).toEqual([]);
      expect(hasSwap(board)).toBe(true);
      if (played.steps.length > 1) seen.combos++;
      if (board.some(isFrozen)) seen.ice++;
      if (played.replaced) seen.replaced++;
    }
    expect(Math.min(seen.combos, seen.ice)).toBeGreaterThan(100);
    // Rare with five kinds. Another test makes one.
    expect(seen.replaced).toBeGreaterThan(0);
  });
});

describe('ice', () => {
  test('comes on as many other gems as it should', () => {
    const rng = seededRng('ice');
    const once = freeze(newBoard(rng), 4, rng);
    expect(once.filter(isFrozen)).toHaveLength(4);
    const twice = freeze(once, 2, rng);
    expect(twice.filter(isFrozen)).toHaveLength(6);
    expect(twice.map((gem) => gem % FROZEN)).toEqual(once.map((gem) => gem % FROZEN));
  });

  test('never takes the last swap away', () => {
    const rng = seededRng('all');
    const board = freeze(newBoard(rng), 1000, rng);
    expect(hasSwap(board)).toBe(true);
    // Nothing more can be frozen.
    expect(freeze(board, 1, rng)).toEqual(board);
  });
});
