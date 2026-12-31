import { useRef, useState, type KeyboardEvent } from 'react';
import { GRID_SIZE } from '../fleet.ts';
import { cellName, COLUMNS } from './text.ts';

export interface Cell {
  /** Words for what can be seen in it, for screen readers. */
  label: string;
  /** Classes for the same. */
  look: string;
  mark?: string;
}

interface Props {
  title: string;
  cellAt: (cell: number) => Cell;
  /** Whether a cell can be chosen. */
  canPick: (cell: number) => boolean;
  onPick: (cell: number) => void;
}

const STEPS: Record<string, readonly [row: number, column: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const range = Array.from({ length: GRID_SIZE }, (_, i) => i);
const clamp = (i: number) => Math.min(Math.max(i, 0), GRID_SIZE - 1);

/** Water with cells to choose. One stop for Tab; the arrow keys move inside. */
export function Grid({ title, cellAt, canPick, onPick }: Props) {
  const [current, setCurrent] = useState(0);
  const grid = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (!step || event.ctrlKey || event.metaKey || event.altKey) return;
    // The page would scroll.
    event.preventDefault();
    const row = clamp(Math.floor(current / GRID_SIZE) + step[0]);
    const column = clamp((current % GRID_SIZE) + step[1]);
    const next = row * GRID_SIZE + column;
    setCurrent(next);
    grid.current!.querySelectorAll('button')[next]!.focus();
  }

  return (
    <div className="sea-battle-grid" role="grid" aria-label={title} ref={grid} onKeyDown={onKeyDown}>
      <div role="presentation" aria-hidden="true">
        <span />
        {COLUMNS.map((column) => (
          <span key={column}>{column}</span>
        ))}
      </div>
      {range.map((row) => (
        <div role="row" key={row}>
          <span aria-hidden="true">{row + 1}</span>
          {range.map((column) => {
            const cell = row * GRID_SIZE + column;
            const { label, look, mark } = cellAt(cell);
            const enabled = canPick(cell);
            return (
              <span role="gridcell" key={column}>
                <button
                  type="button"
                  className={look}
                  aria-label={[cellName(cell), label].filter(Boolean).join(', ')}
                  // Not `disabled`: that would take the focus away when the turn ends.
                  aria-disabled={!enabled}
                  tabIndex={cell === current ? 0 : -1}
                  onFocus={() => setCurrent(cell)}
                  onClick={() => enabled && onPick(cell)}
                >
                  {mark}
                </button>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
