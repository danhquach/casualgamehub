import { cellsOf, freePlaces, GRID_SIZE, SHIPS, type Fleet, type Ship } from '../fleet.ts';

/** Which of `SHIPS` covers a cell, or -1. */
export function shipAt(fleet: Fleet, cell: number): number {
  return fleet.findIndex((ship, i) => cellsOf(ship, SHIPS[i]!.length)!.includes(cell));
}

/** Moves a ship to the free place closest to the one asked for, so that every move works. */
export function moveShip(fleet: Fleet, index: number, to: Ship): Fleet {
  const taken = fleet.flatMap((ship, i) => (i === index ? [] : cellsOf(ship, SHIPS[i]!.length)!));
  const [closest] = freePlaces(SHIPS[index]!.length, new Set(taken))
    .filter(({ vertical }) => vertical === to.vertical)
    .sort((a, b) => distance(a.cell, to.cell) - distance(b.cell, to.cell));
  // The other ships never fill every row or column.
  return fleet.map((ship, i) => (i === index ? closest! : ship));
}

export function turnShip(fleet: Fleet, index: number): Fleet {
  const { cell, vertical } = fleet[index]!;
  return moveShip(fleet, index, { cell, vertical: !vertical });
}

function distance(a: number, b: number): number {
  const rows = Math.floor(a / GRID_SIZE) - Math.floor(b / GRID_SIZE);
  const columns = (a % GRID_SIZE) - (b % GRID_SIZE);
  return Math.abs(rows) + Math.abs(columns);
}
