import { expect, test } from 'vitest';
import { fleetCells, randomFleet, SHIPS, type Fleet } from '../fleet';
import { moveShip, shipAt, turnShip } from './arrange';

/** All at the left, one in each row from the top. */
const rows: Fleet = SHIPS.map((_, row) => ({ cell: row * 10, vertical: false }));

test('finds the ship in a cell', () => {
  expect([0, 4, 5, 10, 41, 42].map((cell) => shipAt(rows, cell))).toEqual([0, 0, -1, 1, 4, -1]);
});

test('a ship goes where the player wants it', () => {
  expect(moveShip(rows, 0, { cell: 95, vertical: false })[0]).toEqual({ cell: 95, vertical: false });
  expect(moveShip(rows, 0, { cell: 1, vertical: false })[0]).toEqual({ cell: 1, vertical: false });
});

test('at the edge or on another ship, it goes to the closest free place', () => {
  expect(moveShip(rows, 0, { cell: 99, vertical: false })[0]).toEqual({ cell: 95, vertical: false });
  expect(moveShip(rows, 4, { cell: 12, vertical: false })[4]).toEqual({ cell: 14, vertical: false });
});

test('turning keeps the first cell where it can', () => {
  const alone = moveShip(rows, 4, { cell: 77, vertical: false });
  expect(turnShip(alone, 4)[4]).toEqual({ cell: 77, vertical: true });
  expect(turnShip(turnShip(alone, 4), 4)).toEqual(alone);
});

test('whatever the player does, the fleet stays valid', () => {
  let seed = 1;
  const randomInt = (max: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % max;
  };
  let fleet = randomFleet(randomInt);
  for (let i = 0; i < 2000; i++) {
    const index = randomInt(SHIPS.length);
    const cell = randomInt(100);
    fleet = i % 3 ? moveShip(fleet, index, { ...fleet[index]!, cell }) : turnShip(fleet, index);
    expect(fleetCells(fleet)).not.toBeNull();  }
});
