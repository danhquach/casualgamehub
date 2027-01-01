/** The gems of one player, and what a swap does with them. Shared by the rules and the screen. */

export const SIZE = 8;
export const CELLS = SIZE * SIZE;

/** The elements. Each has a skill, and they are used in this order. */
export const KINDS = ['fire', 'metal', 'ice', 'earth', 'wood'] as const;
export type Kind = (typeof KINDS)[number];

/** From the top left, row by row. A number is the index of a kind, plus `FROZEN` if in ice. */
export type Board = readonly number[];
export const FROZEN = KINDS.length;

export const kindOf = (gem: number): Kind => KINDS[gem % FROZEN]!;
export const isFrozen = (gem: number) => gem >= FROZEN;

export const rowOf = (cell: number) => Math.floor(cell / SIZE);
export const columnOf = (cell: number) => cell % SIZE;

/** The cells above, below, left and right. */
export function neighboursOf(cell: number): number[] {
  const column = columnOf(cell);
  return [
    ...(cell >= SIZE ? [cell - SIZE] : []),
    ...(cell < CELLS - SIZE ? [cell + SIZE] : []),
    ...(column > 0 ? [cell - 1] : []),
    ...(column < SIZE - 1 ? [cell + 1] : []),
  ];
}

export function swapped(board: Board, from: number, to: number): number[] {
  const next = [...board];
  next[from] = board[to]!;
  next[to] = board[from]!;
  return next;
}

/** Gems of one kind that are cleared together. */
export interface Group {
  kind: Kind;
  cells: number[];
}

/**
 * All lines of three or more of the same kind. Lines of one kind that cross are one group. Ice
 * makes no difference.
 */
export function groupsOf(board: Board): Group[] {
  const groups: Group[] = [];
  const addLine = (cells: number[]) => {
    const crossing = groups.filter((group) => group.cells.some((cell) => cells.includes(cell)));
    const all = new Set([...crossing.flatMap((group) => group.cells), ...cells]);
    for (const group of crossing) groups.splice(groups.indexOf(group), 1);
    groups.push({ kind: kindOf(board[cells[0]!]!), cells: [...all].sort((a, b) => a - b) });
  };
  for (const [step, isStart] of [
    [1, (cell: number) => columnOf(cell) === 0],
    [SIZE, (cell: number) => rowOf(cell) === 0],
  ] as const) {
    for (let start = 0; start < CELLS; start++) {
      if (!isStart(start)) continue;
      let line: number[] = [];
      for (let i = 0; i < SIZE; i++) {
        const cell = start + i * step;
        if (line.length > 0 && kindOf(board[line[0]!]!) !== kindOf(board[cell]!)) {
          if (line.length >= 3) addLine(line);
          line = [];
        }
        line.push(cell);
      }
      if (line.length >= 3) addLine(line);
    }
  }
  return groups;
}

/** Whether the gem in this cell is part of a line. */
function inLine(board: Board, cell: number): boolean {
  const kind = kindOf(board[cell]!);
  const count = (step: number, room: number) => {
    let found = 0;
    while (found < room && kindOf(board[cell + (found + 1) * step]!) === kind) found++;
    return found;
  };
  const [row, column] = [rowOf(cell), columnOf(cell)];
  const across = count(-1, column) + count(1, SIZE - 1 - column);
  const down = count(-SIZE, row) + count(SIZE, SIZE - 1 - row);
  return across >= 2 || down >= 2;
}

/** Why these two cells cannot be swapped, or null. */
export function swapProblem(board: Board, from: number, to: number): string | null {
  if (!neighboursOf(from).includes(to)) return 'Only gems next to each other can be swapped.';
  if (isFrozen(board[from]!) || isFrozen(board[to]!)) return 'A frozen gem cannot be swapped.';
  const next = swapped(board, from, to);
  if (!inLine(next, from) && !inLine(next, to)) return 'That swap makes no line of three.';
  return null;
}

/** Whether there is any swap that makes a line. */
export function hasSwap(board: Board): boolean {
  return board.some((_, cell) =>
    neighboursOf(cell).some((other) => other > cell && swapProblem(board, cell, other) === null),
  );
}
