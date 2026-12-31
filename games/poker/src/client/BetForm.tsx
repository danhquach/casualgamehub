import { useState } from 'react';
import type { PlayerView, View } from '../view.ts';
import { amountOf, chipsText, presetsOf } from './text.ts';

interface Props {
  view: View;
  me: PlayerView;
  active: boolean;
  onBet: (to: number) => void;
}

/** Where a player chooses how much to bet. Only for who can raise, and new for every turn. */
export function BetForm({ view, me, active, onBet }: Props) {
  const { call, raise } = view.options!;
  const { min, max } = raise!;
  // Kept as it was typed, also while it is not a number that is allowed.
  const [text, setText] = useState(String(min));
  const amount = amountOf(text, { min, max });
  const verb = me.bet + call > 0 ? 'Raise to' : 'Bet';
  return (
    <form
      className="poker-bet"
      // The button says what is wrong, not the browser.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (active && amount !== null) onBet(amount);
      }}
    >
      <div className="poker-presets">
        {presetsOf(view, me).map(({ label, to }) => (
          <button key={label} type="button" onClick={() => setText(String(to))}>
            {label}
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label="Amount, slider"
        min={min}
        max={max}
        value={amount ?? min}
        aria-valuetext={chipsText(amount ?? min)}
        onChange={({ target }) => setText(target.value)}
      />
      <div className="poker-amount">
        <input
          aria-label={`Amount, from ${chipsText(min)} to ${chipsText(max)}`}
          aria-invalid={amount === null}
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
        <button type="submit" className="main" aria-disabled={!active || amount === null}>
          {amount === null
            ? `From ${chipsText(min)} to ${chipsText(max)}`
            : `${amount === max ? 'All in:' : verb} ${chipsText(amount)}`}
        </button>
      </div>
    </form>
  );
}
