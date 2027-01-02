import { useEffect, useRef, useState } from 'react';
import type { GameClientProps } from '@hub/game-sdk';
import { TimeLeft, TurnSign, useAct, useLastMove } from '@hub/game-sdk/ui';
import { MAX_MISSED_TURNS, type Action, type Move, type View } from '../view.ts';
import { BetForm } from './BetForm.tsx';
import { Cards, Chips } from './Cards.tsx';
import { Confirm } from './Confirm.tsx';
import { stepOf, useChips, useKnownCards } from './motion.ts';
import { Seats } from './Seats.tsx';
import { useSettled } from './settled.ts';
import './style.css';
import {
  boardText,
  callOf,
  chipsText,
  endedByCards,
  handText,
  lastText,
  placeText,
  potName,
  potOf,
  questionOf,
  resultText,
  statusText,
} from './text.ts';

interface Question {
  text: string;
  yes: string;
  action: Move;
  from: HTMLElement;
  /** It goes away with the turn it was asked in. */
  turnId: string;
}

export default function Poker(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now, holdResult, setResultLook } = props;
  const { phase, handNumber, players, blinds, blindsDoubleAt, street, board, pots, turn } = view;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const status = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element>(null);

  // Cards and chips move when something happened, not when the page is opened in the middle.
  const game = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const [firstView] = useState(view);
  const justBegun = handNumber === 1 && phase === 'playing' && view.last === null;
  const moving = view !== firstView || justBegun;
  const knownCards = useKnownCards(view);
  useChips(game, sky, view);
  useLastMove(holdResult, phase === 'over', 2000);

  const me = players.find(({ seat }) => seat === mySeat) ?? null;
  const canAct = active && !sending;
  const options = turn !== null && turn === mySeat ? view.options : null;
  const turnId =
    me && options && [handNumber, street, me.bet, options.call, options.raise?.min].join(' ');
  // A tap just as the turn begins was meant for something else.
  const settled = useSettled(turnId);
  const canMove = canAct && settled;
  const toCall = me ? callOf(view, me) : 0;
  const nameOf = (seat: string) => seats.find(({ id }) => id === seat)!.name;
  // Who has the turn, and after the hand who won.
  const shown = seats.find(({ id }) => id === (turn ?? pots[0]?.seats[0]));

  // The result names the hand that won, and leaves the table in sight.
  const note = endedByCards(view) ? resultText(view, me, nameOf) : undefined;
  useEffect(() => setResultLook({ note, beside: true }), [setResultLook, note]);

  const [question, setQuestion] = useState<Question | null>(null);
  const asked = question?.turnId === turnId ? question : null;
  /** Sends a move, or first asks whether it is meant. `from` is the button. */
  function move(action: Move, from: HTMLElement) {
    if (!canMove || !me) return;
    const ask = questionOf(action, options!, me);
    setQuestion(ask && { ...ask, action, from, turnId: turnId! });
    if (!ask) void act(action);
  }

  // When the button or field that had the focus is gone, a screen reader continues from the status.
  useEffect(() => {
    if (!lastFocus.current || lastFocus.current.isConnected) return;
    lastFocus.current = null;
    if (document.activeElement === document.body) status.current?.focus({ preventScroll: true });
  }, [view]);

  const bestOf = (seat?: string) => players.find((player) => player.seat === seat)?.best;
  const mainBest = bestOf(pots[0]?.seats[0]);

  // The roles of lists are for Safari, which drops them from lists without bullets.
  return (
    <div className="poker" ref={game} onFocus={({ target }) => (lastFocus.current = target)}>
      <TurnSign
        ref={status}
        icon={shown?.avatar}
        color={shown?.color}
        act={turn !== null && turn === mySeat}
        endsAt={view.endsAt}
        timeLabel={turn === null ? 'Next hand in' : 'Time left'}
        now={now}
      >
        <p>{lastText(view, me, nameOf) || '\u{a0}'}</p>
        {/* Read aloud when cards are dealt. The table shows them. */}
        <p className="poker-read">{boardText(view)}</p>
        <p>
          <strong>{statusText(view, me, nameOf)}</strong>
        </p>
        {me && me.place !== null && phase !== 'over' && (
          <p>You are out, in {placeText(me.place)}. You can go on watching.</p>
        )}
      </TurnSign>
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
          <Cards
            key={handNumber}
            cards={board}
            label="Cards on the table"
            order={(i) => (moving ? i - knownCards : null)}
            best={mainBest}
          />
        ) : (
          <p className="poker-no-cards">No cards on the table yet</p>
        )}
        <p className="poker-pot">
          <Chips /> <strong>Pot: {chipsText(potOf(view))}</strong>
        </p>
        {pots.length > 1 && (
          <ul className="poker-pots" role="list" aria-label="Pots">
            {pots.map((pot, i) => {
              const best = bestOf(pot.seats[0]);
              return (
                <li key={i}>
                  {potName(i, pots.length)}: {chipsText(pot.amount)},{' '}
                  {turn === null ? 'won by' : 'for'}{' '}
                  {new Intl.ListFormat('en').format(pot.seats.map(nameOf))}
                  {handText(view, pot)}
                  {/* The cards on the table only mark the hand that won the main pot. */}
                  {best && best.join() !== mainBest?.join() && (
                    <Cards cards={best} label="The winning hand" order={() => null} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Seats view={view} mySeat={mySeat} seats={seats} moving={moving} />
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
        <div className={`poker-actions ${options ? 'turn' : ''}`}>
          {/* On top of what is above, so that the buttons stay where they are. */}
          <div className="poker-notes">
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
            {asked && (
              <Confirm
                key={asked.text}
                text={asked.text}
                yes={asked.yes}
                active={canMove}
                onYes={() => {
                  setQuestion(null);
                  void act(asked.action);
                }}
                onNo={() => {
                  setQuestion(null);
                  asked.from.focus();
                }}
              />
            )}
          </div>
          {/* Also in sight when the sign is not. */}
          <div className="poker-time" aria-hidden>
            {options && view.endsAt !== null ? (
              <TimeLeft label="Your move" endsAt={view.endsAt} now={now} />
            ) : (
              <p>Not your turn</p>
            )}
          </div>
          <BetForm
            turnId={turnId}
            view={view}
            me={me}
            range={options?.raise ?? null}
            active={canMove}
            onBet={(to, form) =>
              move({ type: 'raise', to }, form.querySelector<HTMLElement>('[type=submit]')!)
            }
          />
          <div className="poker-moves">
            {/* Always the same buttons and never `disabled`, so they keep the focus. */}
            <button
              type="button"
              className="poker-fold"
              aria-disabled={!canMove}
              onClick={({ currentTarget }) => move({ type: 'fold' }, currentTarget)}
            >
              Fold
            </button>
            {/* Keeps the buttons apart, also without cards. */}
            <div>
              {me.cards && !me.folded && (
                <Cards
                  key={handNumber}
                  cards={me.cards}
                  label="Your cards"
                  order={(i) => (moving ? stepOf(i, players.indexOf(me), players.length) : null)}
                />
              )}
            </div>
            <button
              type="button"
              className="main"
              aria-disabled={!canMove}
              onClick={({ currentTarget }) =>
                move({ type: toCall ? 'call' : 'check' }, currentTarget)
              }
            >
              {toCall ? `Call ${chipsText(toCall)}` : 'Check'}
            </button>
          </div>
        </div>
      )}
      <Help />
      <div className="poker-sky" ref={sky} aria-hidden />
    </div>
  );
}

function Help() {
  return (
    <details>
      <summary>How to play</summary>
      <p>
        Everyone has two cards of their own, and up to five come on the table. Who makes the best
        hand of five from these seven wins the pot. If everyone else folds, the last one wins at
        once. The last player with chips wins the match.
      </p>
      <h3>Who shows their cards</h3>
      <ul role="list">
        <li>
          If someone is all in and the betting is over, everyone who did not fold shows their cards.
        </li>
        <li>
          Otherwise, the last one to bet or raise on the river shows first. If nobody did, it is the
          first player left of the dealer.
        </li>
        <li>
          The others follow in order. Who beats or ties the hands shown so far shows their cards. A
          beaten hand stays hidden.
        </li>
        <li>If everyone else folded, the winner shows nothing.</li>
      </ul>
    </details>
  );
}
