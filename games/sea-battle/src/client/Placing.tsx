import { useState } from 'react';
import { randomFleet, SHIPS, type Fleet } from '../fleet.ts';
import { moveShip, shipAt, turnShip } from './arrange.ts';
import { Grid } from './Grid.tsx';

interface Props {
  /** False while nothing can be sent. */
  active: boolean;
  onReady: (fleet: Fleet) => void;
}

const anyFleet = () => randomFleet((max) => Math.floor(Math.random() * max));

/** The player arranges the ships. Only the finished fleet goes to the server. */
export function Placing({ active, onReady }: Props) {
  const [fleet, setFleet] = useState(anyFleet);
  const [selected, setSelected] = useState(0);

  function pick(cell: number) {
    const there = shipAt(fleet, cell);
    if (there !== -1 && there !== selected) setSelected(there);
    else setFleet(moveShip(fleet, selected, { ...fleet[selected]!, cell }));
  }

  return (
    <div className="sea-battle-placing">
      <p>Choose a ship, then the cell where its top or left end goes.</p>
      <div className="row" role="group" aria-label="Ship to move">
        {SHIPS.map(({ name, length }, i) => (
          <button
            key={name}
            type="button"
            aria-pressed={i === selected}
            onClick={() => setSelected(i)}
          >
            {name} ({length})
          </button>
        ))}
      </div>
      <Grid
        title="Your ships"
        canPick={() => true}
        onPick={pick}
        cellAt={(cell) => {
          const ship = shipAt(fleet, cell);
          if (ship === -1) return { label: '', look: '' };
          const { name } = SHIPS[ship]!;
          const chosen = ship === selected;
          return {
            label: chosen ? `${name}, chosen` : name,
            look: chosen ? 'ship chosen' : 'ship',
            ship: fleet[ship]!.cell === cell ? { ...fleet[ship]!, index: ship } : undefined,
          };
        }}
      />
      <div className="row">
        <button type="button" onClick={() => setFleet(turnShip(fleet, selected))}>
          Turn {SHIPS[selected]!.name}
        </button>
        <button type="button" onClick={() => setFleet(anyFleet())}>
          Randomise
        </button>
        <button
          type="button"
          className="main"
          // Not `disabled`: that would take the focus away while it is sent.
          aria-disabled={!active}
          onClick={() => active && onReady(fleet)}
        >
          Ready
        </button>
      </div>
    </div>
  );
}
