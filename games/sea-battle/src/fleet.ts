/** The grid and the ships, for both the rules and the screen. */

export const GRID_SIZE = 10;
export const CELL_COUNT = GRID_SIZE ** 2;

export const SHIPS = [
  { name: 'Flagship', length: 5 },
  { name: 'Galleon', length: 4 },
  { name: 'Frigate', length: 3 },
  { name: 'Cutter', length: 3 },
  { name: 'Sloop', length: 2 },
] as const;

export interface Ship {
  /** The first cell, at the top or left end. Cells are numbered row by row from 0. */
  cell: number;
  /** Goes down from there instead of to the right. */
  vertical: boolean;
}

/** One ship for each of `SHIPS`, in the same order. */
export type Fleet = readonly Ship[];

/** The cells a ship covers, or null if it does not fit on the grid. */
export function cellsOf({ cell, vertical }: Ship, length: number): number[] | null {
  const start = vertical ? Math.floor(cell / GRID_SIZE) : cell % GRID_SIZE;
  if (start + length > GRID_SIZE) return null;
  return Array.from({ length }, (_, i) => cell + i * (vertical ? GRID_SIZE : 1));
}

/** The cells of every ship, or null if a ship is missing, off the grid or on top of another. */
export function fleetCells(fleet: Fleet): number[][] | null {
  if (fleet.length !== SHIPS.length) return null;
  const ships = fleet.map((ship, i) => cellsOf(ship, SHIPS[i]!.length));
  if (!ships.every((cells) => cells !== null)) return null;
  const all = ships.flat();
  return new Set(all).size === all.length ? ships : null;
}

/** Every place where a ship of this length fits without covering a taken cell. */
export function freePlaces(length: number, taken: ReadonlySet<number>): Ship[] {
  const places: Ship[] = [];
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    for (const vertical of [false, true]) {
      const cells = cellsOf({ cell, vertical }, length);
      if (cells?.every((covered) => !taken.has(covered))) places.push({ cell, vertical });
    }
  }
  return places;
}

/** `randomInt` gives a whole number from 0 up to, but not including, `max`. */
export function randomFleet(randomInt: (max: number) => number): Fleet {
  const taken = new Set<number>();
  // The ships cover 17 of 100 cells, so there is always room for the next one.
  return SHIPS.map(({ length }) => {
    const places = freePlaces(length, taken);
    const ship = places[randomInt(places.length)]!;
    for (const cell of cellsOf(ship, length)!) taken.add(cell);
    return ship;
  });
}
