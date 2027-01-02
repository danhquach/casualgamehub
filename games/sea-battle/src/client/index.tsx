import { useRef, useState } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { TurnSign, useAct, useLastMove } from '@hub/game-sdk/ui';
import type { Action, View } from '../view.ts';
import { Mark } from './Grid.tsx';
import { Placing } from './Placing.tsx';
import './style.css';
import { lastShotText, missedText, statusText } from './text.ts';
import { Water } from './Water.tsx';

export default function SeaBattle(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now, holdResult } = props;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const status = useRef<HTMLDivElement>(null);
  // The last ship explodes and sinks.
  useLastMove(holdResult, view.end === 'sunk', 1000);
  const nameOf = (id: SeatId) => seats.find((seat) => seat.id === id)!.name;
  const placing = view.phase === 'placing';
  const canAct = active && !sending;
  const mustPlace = placing && mySeat !== null && !view.boards[mySeat]!.ready;
  const shooter = seats.find(({ id }) => id === view.turn);

  // The one from before the page was opened is not shown as if it came now.
  const { lastShot } = view;
  const shotId = lastShot && `${lastShot.by} ${lastShot.cell}`;
  const [oldShotId] = useState(shotId);

  async function ready(fleet: Extract<Action, { type: 'place' }>['fleet']) {
    // The button that had the focus is gone then.
    if (await act({ type: 'place', fleet })) status.current?.focus();
  }

  // One's own comes first. While the other player places ships, it is the only one.
  const boards = seats
    .filter(({ id }) => !placing || (id === mySeat && view.boards[id]!.ready))
    .sort((a, b) => Number(b.id === mySeat) - Number(a.id === mySeat));
  const missed = missedText(view, mySeat);

  return (
    <div className="sea-battle">
      <TurnSign
        ref={status}
        icon={shooter?.avatar}
        color={shooter?.color}
        act={mustPlace || (view.turn !== null && view.turn === mySeat)}
        endsAt={view.endsAt}
        now={now}
      >
        <p>{lastShotText(view, mySeat, nameOf)}</p>
        <p>
          <strong>{statusText(view, mySeat, nameOf)}</strong>
        </p>
        {missed && (
          <p>
            <span aria-hidden>⚠️</span> <strong>{missed}</strong>
          </p>
        )}
      </TurnSign>
      {refusal && <p role="alert">{refusal}</p>}
      {mustPlace && (
        <Placing active={canAct} onReady={(fleet) => void ready([...fleet])} />
      )}
      {boards.length > 0 && (
        <>
          <div className={`sea-battle-boards ${mySeat ? '' : 'watching'}`}>
            {boards.map(({ id, name, avatar }) => (
              <Water
                key={id}
                title={id === mySeat ? 'Your ships' : `${name}'s ships`}
                icon={id === mySeat ? '⚓' : mySeat ? '🎯' : avatar}
                // The viewer's own, or for who only watches, the first player's.
                home={id === (mySeat ?? seats[0]!.id)}
                aim={view.turn && (view.turn === id ? 'away' : 'here')}
                board={view.boards[id]!}
                lastShot={
                  lastShot && lastShot.by !== id ? { ...lastShot, isNew: shotId !== oldShotId } : null
                }
                onShoot={
                  canAct && view.turn === mySeat && id !== mySeat
                    ? (cell) => void act({ type: 'shoot', cell })
                    : null
                }
              />
            ))}
          </div>
          {/* Also loads these pictures before the first shot. */}
          <p className="muted sea-battle-legend">
            <Mark kind="miss" /> miss, <Mark kind="hit" /> hit, <Mark kind="sunk" /> sunk. The last
            shot has a thick border.
          </p>
        </>
      )}
    </div>
  );
}
