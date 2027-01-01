import type { Ctx, GameModule, Rng } from '@hub/game-sdk';
import { CELL_COUNT, cellsOf, GRID_SIZE, randomFleet, SHIPS } from '../fleet.ts';
import type { Action, Board, View } from '../view.ts';

/** Places the ships by chance. Shoots around ships that are hit, and otherwise at every other cell. */
export const bot: GameModule<unknown, Action, View>['bot'] = ({ rng }: Ctx, view, seat) => {
  const { phase, boards, turn } = view;
  if (phase === 'placing' && !boards[seat]!.ready) {
    const fleet = [...randomFleet(rng.int)];
    return { action: { type: 'place', fleet }, waitMs: 2000 + rng.int(3000) };
  }
  if (phase !== 'playing' || turn !== seat) return null;
  const [, target] = Object.entries(boards).find(([id]) => id !== seat)!;
  const action = { type: 'shoot', cell: aim(target, rng) } as const;
  return { action, waitMs: 1300 + rng.int(1400) };
};

/** A cell that nobody has shot at. */
export function aim({ shots, ships }: Board, rng: Rng): number {
  const shot = new Set(shots.map(({ cell }) => cell));
  const sunk = new Set(ships.flatMap((ship) => cellsOf(ship, SHIPS[ship.index]!.length)!));
  const open = new Set(shots.flatMap(({ cell, hit }) => (hit && !sunk.has(cell) ? cell : [])));
  const pick = (cells: readonly number[]) => cells[rng.int(cells.length)]!;

  const near: number[] = [];
  /** At the end of two or more hits in a row. */
  const inLine: number[] = [];
  for (const hit of open) {
    for (const step of [1, -1, GRID_SIZE, -GRID_SIZE]) {
      const next = neighbour(hit, step);
      if (next === null || shot.has(next)) continue;
      near.push(next);
      const back = neighbour(hit, -step);
      if (back !== null && open.has(back)) inLine.push(next);
    }
  }
  if (inLine.length > 0) return pick(inLine);
  if (near.length > 0) return pick(near);
  const free = Array.from({ length: CELL_COUNT }, (_, cell) => cell).filter((c) => !shot.has(c));
  // Every ship covers one of these.
  const spread = free.filter((cell) => (Math.floor(cell / GRID_SIZE) + cell) % 2 === 0);
  return pick(spread.length > 0 ? spread : free);
}

/** The next cell in this direction, or null at the edge. */
function neighbour(cell: number, step: number): number | null {
  const next = cell + step;
  if (next < 0 || next >= CELL_COUNT) return null;
  const sameRow = Math.floor(next / GRID_SIZE) === Math.floor(cell / GRID_SIZE);
  return Math.abs(step) === 1 && !sameRow ? null : next;
}
