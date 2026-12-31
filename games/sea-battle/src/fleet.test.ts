import { seededRng } from '@hub/game-sdk/rng';
import { expect, test } from 'vitest';
import { cellsOf, fleetCells, randomFleet, SHIPS, type Fleet } from './fleet';

const across = (cell: number) => ({ cell, vertical: false });
const down = (cell: number) => ({ cell, vertical: true });
/** One ship at the start of each of the first five rows. */
const rows: Fleet = [0, 10, 20, 30, 40].map(across);

test('the ships are 5, 4, 3, 3 and 2 long', () => {
  expect(SHIPS.map(({ length }) => length)).toEqual([5, 4, 3, 3, 2]);
});

test('a ship covers cells to the right or down', () => {
  expect(cellsOf(across(12), 3)).toEqual([12, 13, 14]);
  expect(cellsOf(down(12), 3)).toEqual([12, 22, 32]);
});

test('a ship ends at the edge and does not go on in the next row', () => {
  expect(cellsOf(across(5), 5)).toEqual([5, 6, 7, 8, 9]);
  expect(cellsOf(across(6), 5)).toBeNull();
  expect(cellsOf(across(99), 2)).toBeNull();
  expect(cellsOf(down(59), 5)).toEqual([59, 69, 79, 89, 99]);
  expect(cellsOf(down(69), 5)).toBeNull();
});

test('ships next to each other are fine', () => {
  expect(fleetCells(rows)).toHaveLength(5);
});

test.each<[string, Fleet]>([
  ['one ship is off the grid', [across(6), ...rows.slice(1)]],
  ['two ships share a cell', [down(0), ...rows.slice(1)]],
  ['two ships are in the same place', [across(10), ...rows.slice(1)]],
  ['a ship is missing', rows.slice(1)],
  ['there is a ship too many', [...rows, across(50)]],
])('a fleet is not valid when %s', (_, fleet) => {
  expect(fleetCells(fleet)).toBeNull();
});

test('random fleets are always valid and differ', () => {
  const rng = seededRng('fleets');
  const fleets = Array.from({ length: 300 }, () => randomFleet((max) => rng.int(max)));
  for (const fleet of fleets) expect(fleetCells(fleet)).not.toBeNull();
  expect(new Set(fleets.map((fleet) => JSON.stringify(fleet))).size).toBe(300);
  expect(new Set(fleets.flat().map((ship) => ship.vertical)).size).toBe(2);
});
