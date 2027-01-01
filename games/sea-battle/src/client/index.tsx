import { useRef } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { TimeLeft, useAct } from '@hub/game-sdk/ui';
import type { Action, View } from '../view.ts';
import { Mark } from './Grid.tsx';
import { Placing } from './Placing.tsx';
import './style.css';
import { lastShotText, missedText, statusText } from './text.ts';
import { Water } from './Water.tsx';

export default function SeaBattle(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now } = props;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const status = useRef<HTMLDivElement>(null);
  const nameOf = (id: SeatId) => seats.find((seat) => seat.id === id)!.name;
  const placing = view.phase === 'placing';
  const canAct = active && !sending;

  async function ready(fleet: Extract<Action, { type: 'place' }>['fleet']) {
    // The button that had the focus is gone then.
    if (await act({ type: 'place', fleet })) status.current?.focus();
  }

  // The water to shoot at comes first. While the other player places ships, there is only one's own.
  const boards = seats
    .filter(({ id }) => !placing || (id === mySeat && view.boards[id]!.ready))
    .sort((a, b) => Number(a.id === mySeat) - Number(b.id === mySeat));
  const missed = missedText(view, mySeat);

  return (
    <div className="sea-battle">
      <div className="sea-battle-status" ref={status} tabIndex={-1}>
        <div aria-live="polite">
          <p>{lastShotText(view, mySeat, nameOf)}</p>
          <p className={view.turn && view.turn === mySeat ? 'my-turn' : ''}>
            <strong>{statusText(view, mySeat, nameOf)}</strong>
          </p>
          {missed && <p className="warning">{missed}</p>}
        </div>
        {view.endsAt !== null && <TimeLeft endsAt={view.endsAt} now={now} />}
      </div>
      {refusal && <p role="alert">{refusal}</p>}
      {placing && mySeat && !view.boards[mySeat]!.ready && (
        <Placing active={canAct} onReady={(fleet) => void ready([...fleet])} />
      )}
      {boards.length > 0 && (
        <>
          <div className="sea-battle-boards">
            {boards.map(({ id, name }) => (
              <Water
                key={id}
                title={id === mySeat ? 'Your ships' : `${name}'s ships`}
                board={view.boards[id]!}
                lastShot={view.lastShot && view.lastShot.by !== id ? view.lastShot.cell : null}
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
