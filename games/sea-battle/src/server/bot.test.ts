import { seededRng } from '@hub/game-sdk/rng';
import { expect, test } from 'vitest';
import { GRID_SIZE, type Ship } from '../fleet';
import { aim } from './bot';

const board = (shots: [cell: number, hit: boolean][], sunk: (Ship & { index: number })[] = []) => ({
  ready: true,
  shots: shots.map(([cell, hit]) => ({ cell, hit })),
  ships: sunk.map((ship) => ({ ...ship, sunk: true })),
  missed: 0,
});

/** All cells it may choose. */
const aims = (on: ReturnType<typeof board>) => {
  const rng = seededRng('aim');
  return [...new Set(Array.from({ length: 300 }, () => aim(on, rng)))].sort((a, b) => a - b);
};

test('shoots next to a hit, not beyond the edge and not where it already shot', () => {
  expect(aims(board([[9, true], [8, false]]))).toEqual([9 + GRID_SIZE]);
});

test('follows a line of hits', () => {
  expect(aims(board([[44, true], [45, true]]))).toEqual([43, 46]);
});

test('leaves a sunk ship alone', () => {
  const sloop = { index: 4, cell: 44, vertical: false };
  const cells = aims(board([[44, true], [45, true]], [sloop]));
  expect(cells.length).toBeGreaterThan(40);
  expect(cells).not.toContain(44);
});
