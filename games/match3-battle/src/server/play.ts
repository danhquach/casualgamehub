import type { Rng } from '@hub/game-sdk';
import {
  CELLS,
  columnOf,
  FROZEN,
  groupsOf,
  hasSwap,
  isFrozen,
  KINDS,
  neighboursOf,
  SIZE,
  swapped,
  type Board,
  type Group,
} from '../board.ts';
import type { Step } from '../view.ts';

/** What happens to a board. Gems are only drawn when they fall, so nobody can know them before. */

/** After this many steps in one move, the board is replaced, so every move comes to an end. */
export const MAX_STEPS = 12;

/** A board without lines and with at least one swap. */
export function newBoard(rng: Rng): number[] {
  for (;;) {
    const board: number[] = [];
    for (let cell = 0; cell < CELLS; cell++) {
      const makesLine = (gem: number) =>
        (columnOf(cell) >= 2 && board[cell - 1] === gem && board[cell - 2] === gem) ||
        (board[cell - SIZE] === gem && board[cell - 2 * SIZE] === gem);
      const possible = KINDS.map((_, gem) => gem).filter((gem) => !makesLine(gem));
      board.push(possible[rng.int(possible.length)]!);
    }
    if (hasSwap(board)) return board;
  }
}

/** Takes the gems away and melts the ice next to them. Then gems fall down, and new ones follow. */
function clear(board: Board, cleared: readonly number[], rng: Rng): number[] {
  const melting = new Set(cleared.flatMap(neighboursOf));
  const next = board.map((gem, cell) => (melting.has(cell) ? gem % FROZEN : gem));
  for (let column = 0; column < SIZE; column++) {
    const cells = Array.from({ length: SIZE }, (_, row) => row * SIZE + column);
    const left = cells.filter((cell) => !cleared.includes(cell)).map((cell) => next[cell]!);
    const fresh = Array.from({ length: SIZE - left.length }, () => rng.int(KINDS.length));
    [...fresh, ...left].forEach((gem, row) => (next[cells[row]!] = gem));
  }
  return next;
}

export interface Played {
  steps: Step[];
  /** The groups of each step. */
  groups: Group[][];
  /** In the end. Not the one of the last step if there was no swap left. */
  board: number[];
  replaced: boolean;
}

/** Carries out a swap that makes a line, with everything that follows from it. */
export function playSwap(board: Board, from: number, to: number, rng: Rng): Played {
  const steps: Step[] = [];
  const groups: Group[][] = [];
  let next = swapped(board, from, to);
  for (let found = groupsOf(next); found.length > 0; found = groupsOf(next)) {
    if (steps.length === MAX_STEPS) return { steps, groups, board: newBoard(rng), replaced: true };
    const cleared = found.flatMap(({ cells }) => cells).sort((a, b) => a - b);
    next = clear(next, cleared, rng);
    steps.push({ cleared, board: next });
    groups.push(found);
  }
  const replaced = !hasSwap(next);
  return { steps, groups, board: replaced ? newBoard(rng) : next, replaced };
}

/** Puts ice on up to `count` gems, but never takes the last swap away. */
export function freeze(board: Board, count: number, rng: Rng): number[] {
  const next = [...board];
  const cells = next.flatMap((gem, cell) => (isFrozen(gem) ? [] : [cell]));
  for (let left = count; left > 0 && cells.length > 0; ) {
    const [cell] = cells.splice(rng.int(cells.length), 1);
    next[cell!]! += FROZEN;
    if (hasSwap(next)) left--;
    else next[cell!]! -= FROZEN;
  }
  return next;
}
