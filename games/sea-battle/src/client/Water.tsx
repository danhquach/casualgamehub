import { useEffect, useRef } from 'react';
import { cellsOf, SHIPS } from '../fleet.ts';
import type { Board, View } from '../view.ts';
import { Grid, type Cell } from './Grid.tsx';

interface Props {
  title: string;
  /** Only for the eye. */
  icon: string;
  /** Its water looks different from that of the other board. */
  home: boolean;
  /** Whether the next shot goes here or to the other board. Null while nobody has the turn. */
  aim: 'here' | 'away' | null;
  board: Board;
  /** The last shot, if it was at this board. New ones show an effect. */
  lastShot: (NonNullable<View['lastShot']> & { isNew: boolean }) | null;
  /** Null when the viewer cannot shoot here now. */
  onShoot: ((cell: number) => void) | null;
}

/** The board of one player during and after the match. */
export function Water({ title, icon, home, aim, board, lastShot, onShoot }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const effect =
    lastShot?.isNew ? (lastShot.sunkShip !== null ? 'sunk' : lastShot.hit ? 'hit' : 'miss') : undefined;
  const shakenBy = effect && effect !== 'miss' ? lastShot!.cell : null;
  useEffect(() => {
    if (shakenBy === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const translate = ['0', '-4px 2px', '4px -2px', '-3px', '3px', '0'];
    grid.current!.animate({ translate }, 350);
  }, [shakenBy]);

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
      cell === lastShot?.cell && 'last shot',
    ];
    const look = [
      ship && 'ship',
      ship?.sunk ? 'sunk' : hit && 'hit',
      cell === lastShot?.cell && 'last',
    ];
    return {
      label: label.filter(Boolean).join(', '),
      look: look.filter(Boolean).join(' '),
      mark: ship?.sunk ? 'sunk' : hit === undefined ? undefined : hit ? 'hit' : 'miss',
      ship: ship?.cell === cell ? ship : undefined,
      sinking: effect === 'sunk' && ship?.index === lastShot!.sunkShip,
      effect: cell === lastShot?.cell ? effect : undefined,
    };
  }

  return (
    <div className={`sea-battle-water ${home ? 'home' : 'enemy'} ${aim ?? ''}`}>
      <h3>
        <span aria-hidden>{icon}</span> {title}
      </h3>
      <div ref={grid}>
        <Grid
          title={title}
          cellAt={cellAt}
          canPick={(cell) => onShoot !== null && !shots.has(cell)}
          onPick={(cell) => onShoot?.(cell)}
        />
      </div>
      <ul aria-label={`${title}: afloat and sunk`}>
        {SHIPS.map(({ name, length }, i) => (
          <li key={name}>{sunk.has(i) ? <s>{name}</s> : `${name} (${length})`}{sunk.has(i) && ' sunk'}</li>
        ))}
      </ul>
    </div>
  );
}
