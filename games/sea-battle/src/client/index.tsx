import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { CELL_COUNT, cellsOf, GRID_SIZE, randomFleet, SHIPS } from '../fleet.ts';
import type { Action, Board, View } from '../view.ts';

const cellName = (cell: number) =>
  `${'ABCDEFGHIJ'[cell % GRID_SIZE]}${Math.floor(cell / GRID_SIZE) + 1}`;

/** A first, plain screen. */
export default function SeaBattle(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send } = props;
  const nameOf = (id: SeatId | null) => seats.find((seat) => seat.id === id)?.name;
  const placing = view.phase === 'placing';

  return (
    <div>
      {placing && mySeat && !view.boards[mySeat]!.ready && (
        <button
          type="button"
          disabled={!active}
          onClick={() => {
            const fleet = randomFleet((max) => Math.floor(Math.random() * max));
            void send({ type: 'place', fleet: [...fleet] });
          }}
        >
          Place my ships at random
        </button>
      )}
      <p aria-live="polite">
        {placing && 'Waiting for both players to place their ships.'}
        {view.turn && (view.turn === mySeat ? 'Your turn' : `${nameOf(view.turn)}'s turn`)}
      </p>
      {!placing &&
        seats.map(({ id }) => (
          <Water
            key={id}
            title={id === mySeat ? 'Your ships' : `${nameOf(id)}'s ships`}
            board={view.boards[id]!}
            onShoot={
              active && view.turn === mySeat && id !== mySeat
                ? (cell) => void send({ type: 'shoot', cell })
                : null
            }
          />
        ))}
    </div>
  );
}

interface WaterProps {
  title: string;
  board: Board;
  onShoot: ((cell: number) => void) | null;
}

function Water({ title, board, onShoot }: WaterProps) {
  const shots = new Map(board.shots.map(({ cell, hit }) => [cell, hit]));
  const ships = new Set(board.ships.flatMap((ship) => cellsOf(ship, SHIPS[ship.index]!.length)!));
  return (
    <div role="group" aria-label={title}>
      <h3>{title}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)` }}>
        {Array.from({ length: CELL_COUNT }, (_, cell) => {
          const hit = shots.get(cell);
          const state = hit === undefined ? '' : hit ? ', hit' : ', miss';
          const mark = hit === undefined ? (ships.has(cell) ? '■' : '') : hit ? '✕' : '•';
          return (
            <button
              key={cell}
              type="button"
              aria-label={`${cellName(cell)}${state}`}
              disabled={!onShoot || hit !== undefined}
              onClick={() => onShoot?.(cell)}
              style={{ minHeight: '1.75rem', padding: 0 }}
            >
              {mark}
            </button>
          );
        })}
      </div>
    </div>
  );
}
