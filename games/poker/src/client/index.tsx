import { useEffect, useRef } from 'react';
import type { GameClientProps } from '@hub/game-sdk';
import { TimeLeft, useAct } from '@hub/game-sdk/ui';
import { MAX_MISSED_TURNS, type Action, type View } from '../view.ts';
import { BetForm } from './BetForm.tsx';
import { Cards, Chips } from './Cards.tsx';
import { Seats } from './Seats.tsx';
import './style.css';
import {
  boardText,
  chipsText,
  lastText,
  placeText,
  potName,
  potOf,
  statusText,
} from './text.ts';

export default function Poker(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now } = props;
  const { phase, handNumber, players, blinds, blindsDoubleAt, street, board, pots, turn } = view;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const status = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element>(null);

  const me = players.find(({ seat }) => seat === mySeat) ?? null;
  const canAct = active && !sending;
  const options = turn !== null && turn === mySeat ? view.options : null;
  const nameOf = (seat: string) => seats.find(({ id }) => id === seat)!.name;
  const move = (action: Action) => () => canAct && options && void act(action);

  // When the button or field that had the focus is gone, a screen reader continues from the status.
  useEffect(() => {
    if (!lastFocus.current || lastFocus.current.isConnected) return;
    lastFocus.current = null;
    if (document.activeElement === document.body) status.current?.focus({ preventScroll: true });
  }, [view]);

  // The roles of lists are for Safari, which drops them from lists without bullets.
  return (
    <div className="poker" onFocus={({ target }) => (lastFocus.current = target)}>
      <div className="poker-status" ref={status} tabIndex={-1}>
        <div aria-live="polite">
          <p>{lastText(view, me, nameOf)}</p>
          {/* Read aloud when cards are dealt. The table shows them. */}
          <p className="poker-read">{boardText(view)}</p>
          <p>
            <strong>{statusText(view, me, nameOf)}</strong>
          </p>
          {me && me.place !== null && phase !== 'over' && (
            <p>You are out, in {placeText(me.place)}. You can go on watching.</p>
          )}
        </div>
        {view.endsAt !== null && (
          <TimeLeft
            label={turn === null ? 'Next hand in' : 'Time left'}
            endsAt={view.endsAt}
            now={now}
          />
        )}
      </div>
      <p className="muted">
        Hand {handNumber}. Blinds {chipsText(blinds.small)} and {chipsText(blinds.big)}
        {blindsDoubleAt !== null &&
          (blindsDoubleAt > now()
            ? `, double in ${Math.ceil((blindsDoubleAt - now()) / 60_000)} min`
            : ', double in the next hand')}
        . Play chips only, with no cash value.
      </p>
      <section className="poker-table" aria-label="Table">
        {board.length > 0 ? (
          <Cards cards={board} label="Cards on the table" />
        ) : (
          <p className="poker-no-cards">No cards on the table yet</p>
        )}
        <p>
          <Chips /> <strong>Pot: {chipsText(potOf(view))}</strong>
        </p>
        {pots.length > 1 && (
          <ul role="list" aria-label="Pots">
            {pots.map(({ amount, seats: owners }, i) => (
              <li key={i}>
                {potName(i, pots.length)}: {chipsText(amount)},{' '}
                {turn === null ? 'won by' : 'for'}{' '}
                {new Intl.ListFormat('en').format(owners.map(nameOf))}
              </li>
            ))}
          </ul>
        )}
      </section>
      <Seats view={view} mySeat={mySeat} seats={seats} />
      {phase === 'over' && (
        <section aria-label="Final standings">
          <h3>Final standings</h3>
          <ul role="list">
            {players
              .toSorted((a, b) => a.place! - b.place!)
              .map(({ seat, place }) => (
                <li key={seat}>
                  {placeText(place!)}: {nameOf(seat)}
                </li>
              ))}
          </ul>
        </section>
      )}
      {me?.place === null && (
        <div className="poker-actions">
          {me.away && active && (
            <div className="row">
              <span>
                You missed turns, so you get less time. After {MAX_MISSED_TURNS} in a row, you are
                out.
              </span>
              <button
                type="button"
                aria-disabled={!canAct}
                onClick={() => canAct && void act({ type: 'back' })}
              >
                I am back
              </button>
            </div>
          )}
          {refusal && <p role="alert">{refusal}</p>}
          {options?.raise && (
            <BetForm
              // Whenever the same player can bet again, one of these is different.
              key={`${handNumber} ${street} ${options.raise.min}`}
              view={view}
              me={me}
              active={canAct}
              onBet={(to) => void act({ type: 'raise', to })}
            />
          )}
          <div className="poker-moves">
            {me.cards && !me.folded && <Cards cards={me.cards} label="Your cards" />}
            {/* Always the same buttons and never `disabled`, so they keep the focus. */}
            <button
              type="button"
              aria-disabled={!canAct || !options}
              onClick={move({ type: 'fold' })}
            >
              Fold
            </button>
            <button
              type="button"
              className="main"
              aria-disabled={!canAct || !options}
              onClick={move({ type: options?.call ? 'call' : 'check' })}
            >
              {options?.call ? `Call ${chipsText(options.call)}` : 'Check'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
