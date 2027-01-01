import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { columnOf, neighboursOf, rowOf, SIZE } from '../board.ts';
import { Gem } from './Gem.tsx';
import { cellTowards, SWAP_MS, type Shown } from './show.ts';
import { cellText } from './text.ts';

const ROWS = Array.from({ length: SIZE }, (_, row) => row);
const ARROWS: Readonly<Record<string, readonly [x: number, y: number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** All gems, each in its place. They move there by themselves. */
export function Gems({ shown }: { shown: Shown }) {
  const { gems, clearing, fallMs } = shown;
  const time = { '--move': `${fallMs || SWAP_MS}ms` } as CSSProperties;
  // In the order of their ids: an element that changes its place in the page would jump.
  const placed = gems.map((gem, cell) => ({ ...gem, cell })).sort((a, b) => a.id - b.id);
  return (
    <div className="match3-battle-gems" style={time} aria-hidden>
      {placed.map(({ id, gem, drop, cell }) => {
        const place = { '--x': columnOf(cell), '--y': rowOf(cell), '--drop': drop };
        return (
          <div
            key={id}
            className={`${drop > 0 ? 'new' : ''} ${clearing.includes(cell) ? 'clearing' : ''}`}
            style={place as CSSProperties}
          >
            <Gem gem={gem} />
          </div>
        );
      })}
    </div>
  );
}

interface Props {
  shown: Shown;
  /** False when the player cannot swap at all, such as before the start. */
  active: boolean;
  onSwap: (from: number, to: number) => void;
  /** Shown over the gems. */
  children?: ReactNode;
}

/**
 * The player's own board. Swipe a gem, or choose it and then the one next to it. With a keyboard,
 * the arrow keys go to another gem.
 */
export function Board({ shown, active, onSwap, children }: Props) {
  /** The id of a gem, so the choice moves with it and ends when it is cleared. */
  const [choice, setChoice] = useState<number | null>(null);
  /** The one cell that Tab goes to. */
  const [current, setCurrent] = useState(0);
  const swipe = useRef<{ cell: number; x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const chosen = active ? shown.gems.findIndex(({ id }) => id === choice) : -1;

  function swap(from: number, to: number) {
    // Too early: the choice stays, so another tap is enough.
    if (!active || shown.busy) return;
    setChoice(null);
    onSwap(from, to);
  }

  function choose(cell: number) {
    setCurrent(cell);
    // The end of a swipe is not a click.
    if (swiped.current) return;
    if (chosen >= 0 && neighboursOf(chosen).includes(cell)) swap(chosen, cell);
    else setChoice(cell === chosen ? null : shown.gems[cell]!.id);
  }

  function move(event: PointerEvent) {
    // The button of a mouse can be released outside of the board.
    if (event.buttons === 0) swipe.current = null;
    const start = swipe.current;
    if (!start) return;
    const [x, y] = [event.clientX - start.x, event.clientY - start.y];
    const cellSize = grid.current!.clientWidth / SIZE;
    if (Math.max(Math.abs(x), Math.abs(y)) < cellSize / 2) return;
    swipe.current = null;
    swiped.current = true;
    const to = cellTowards(start.cell, x, y);
    if (to !== null) swap(start.cell, to);
  }

  function press(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const cell = cellTowards(current, ...arrow);
    if (cell === null) return;
    setCurrent(cell);
    grid.current!.querySelectorAll('button')[cell]!.focus();
  }

  return (
    <div className="match3-battle-board">
      <Gems shown={shown} />
      {children}
      <div
        className="match3-battle-cells"
        role="grid"
        aria-label="Your gems"
        aria-busy={shown.busy}
        aria-disabled={!active}
        ref={grid}
        onKeyDown={press}
        onPointerMove={move}
        onPointerUp={() => (swipe.current = null)}
        onPointerCancel={() => (swipe.current = null)}
      >
        {ROWS.map((row) => (
          <div key={row} role="row">
            {ROWS.map((column) => {
              const cell = row * SIZE + column;
              return (
                <button
                  key={column}
                  type="button"
                  role="gridcell"
                  aria-label={cellText(shown.gems[cell]!.gem, cell)}
                  aria-selected={cell === chosen}
                  tabIndex={cell === current ? 0 : -1}
                  onPointerDown={({ clientX, clientY, isPrimary, button }) => {
                    if (!isPrimary || button !== 0) return;
                    swiped.current = false;
                    swipe.current = { cell, x: clientX, y: clientY };
                  }}
                  onClick={({ detail }) => {
                    // From the keyboard, there was no swipe before.
                    if (detail === 0) swiped.current = false;
                    choose(cell);
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
