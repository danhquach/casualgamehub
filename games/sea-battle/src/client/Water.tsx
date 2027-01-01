import { cellsOf, SHIPS } from '../fleet.ts';
import type { Board } from '../view.ts';
import { Grid, type Cell } from './Grid.tsx';

interface Props {
  title: string;
  board: Board;
  /** The cell of the last shot, if it was at this board. */
  lastShot: number | null;
  /** Null when the viewer cannot shoot here now. */
  onShoot: ((cell: number) => void) | null;
}

/** The board of one player during and after the match. */
export function Water({ title, board, lastShot, onShoot }: Props) {
  const shots = new Map(board.shots.map(({ cell, hit }) => [cell, hit]));
  const ships = new Map(
    board.ships.flatMap((ship) =>
      cellsOf(ship, SHIPS[ship.index]!.length)!.map((cell) => [cell, ship] as const),
    ),
  );
  const sunk = new Set(board.ships.filter((ship) => ship.sunk).map(({ index }) => index));

  function cellAt(cell: number): Cell {
    const hit = shots.get(cell);
    const ship = ships.get(cell);
    const label = [
      ship && SHIPS[ship.index]!.name,
      ship?.sunk ? 'sunk' : hit === undefined ? '' : hit ? 'hit' : 'miss',
      cell === lastShot && 'last shot',
    ];
    const look = [
      ship && 'ship',
      ship?.sunk ? 'sunk' : hit && 'hit',
      cell === lastShot && 'last',
    ];
    return {
      label: label.filter(Boolean).join(', '),
      look: look.filter(Boolean).join(' '),
      mark: ship?.sunk ? 'sunk' : hit === undefined ? undefined : hit ? 'hit' : 'miss',
      ship: ship?.cell === cell ? ship : undefined,
    };
  }

  return (
    <div>
      <h3>{title}</h3>
      <Grid
        title={title}
        cellAt={cellAt}
        canPick={(cell) => onShoot !== null && !shots.has(cell)}
        onPick={(cell) => onShoot?.(cell)}
      />
      <ul aria-label={`${title}: afloat and sunk`}>
        {SHIPS.map(({ name, length }, i) => (
          <li key={name}>{sunk.has(i) ? <s>{name}</s> : `${name} (${length})`}{sunk.has(i) && ' sunk'}</li>
        ))}
      </ul>
    </div>
  );
}
