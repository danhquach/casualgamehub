import { useState } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { TurnSign, useAct } from '@hub/game-sdk/ui';
import { MAX_MISSED_TURNS, type Action, type Guess, type View } from '../view.ts';
import './style.css';

const HINTS = { higher: '↑ higher', lower: '↓ lower', here: '✓ found' };

export default function Template(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now } = props;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const [number, setNumber] = useState('');
  const nameOf = (id: SeatId) => seats.find((seat) => seat.id === id)!.name;
  const myTurn = view.turn !== null && view.turn === mySeat;
  const playing = seats.find(({ id }) => id === view.turn);
  const me = view.players.find(({ seat }) => seat === mySeat);
  const textOf = ({ by, number: guess, hint }: Guess) => `${nameOf(by)}: ${guess} ${HINTS[hint]}`;
  const last = view.guesses.at(-1);

  return (
    <div className="template">
      <TurnSign
        icon={playing?.avatar}
        color={playing?.color}
        act={myTurn}
        endsAt={view.endsAt}
        now={now}
      >
        <p>{last && textOf(last)}</p>
        <p>
          <strong>{playing && (myTurn ? 'Your turn.' : `${playing.name}'s turn.`)}</strong>
        </p>
        {view.turn && me && me.missed > 0 && (
          <p>
            Turns you missed: {me.missed}. At {MAX_MISSED_TURNS} in a row you are out.
          </p>
        )}
        {view.turn && mySeat && !me && <p>You are out: you missed too many turns.</p>}
      </TurnSign>
      {me && view.turn && (
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!active || !myTurn || sending) return;
            void act({ guess: Number(number) }).then((ok) => ok && setNumber(''));
          }}
        >
          <label className="field">
            Your guess, from 1 to {view.highest}
            <input
              type="number"
              required
              min={1}
              max={view.highest}
              value={number}
              onChange={({ target }) => setNumber(target.value)}
            />
          </label>
          {/* Not `disabled`: that would take the focus away when the turn ends. */}
          <button type="submit" className="main" aria-disabled={!active || !myTurn || sending}>
            Guess
          </button>
        </form>
      )}
      {refusal && <p role="alert">{refusal}</p>}
      <ol aria-label="Guesses">
        {view.guesses.map((guess, i) => (
          <li key={i}>{textOf(guess)}</li>
        ))}
      </ol>
    </div>
  );
}
