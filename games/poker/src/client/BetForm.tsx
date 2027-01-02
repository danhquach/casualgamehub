import { useState } from 'react';
import type { Options, PlayerView, View } from '../view.ts';
import { amountOf, callOf, chipsText, presetsOf } from './text.ts';

interface Props {
  /** A new one for every turn, and null between them. */
  turnId: string | null;
  view: View;
  me: PlayerView;
  /** Null while the player cannot raise. The form stays, so that nothing moves. */
  range: Options['raise'];
  active: boolean;
  /** `form` is where it came from. */
  onBet: (to: number, form: HTMLFormElement) => void;
}

const NOTHING = { min: 0, max: 0 };

/** Where a player chooses how much to bet. The buttons stay, so they keep the focus. */
export function BetForm({ turnId, view, me, range, active, onBet }: Props) {
  const { min, max } = range ?? NOTHING;
  // Kept as it was typed, also while it is not a number that is allowed.
  const [text, setText] = useState(range ? String(min) : '');
  const [textFor, setTextFor] = useState(turnId);
  if (textFor !== turnId) {
    setTextFor(turnId);
    setText(range ? String(min) : '');
  }
  const amount = range && amountOf(text, range);
  const canPick = active && range !== null;
  const canBet = active && amount !== null;
  const raising = me.bet + callOf(view, me) > 0;
  const buttonText = () => {
    if (!range) return raising ? 'Raise' : 'Bet';
    if (amount === null) return `From ${chipsText(min)} to ${chipsText(max)}`;
    return `${amount === max ? 'All in:' : raising ? 'Raise to' : 'Bet'} ${chipsText(amount)}`;
  };
  return (
    <form
      className="poker-bet"
      // The button says what is wrong, not the browser.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canBet) onBet(amount, event.currentTarget);
      }}
    >
      <div className="poker-presets">
        {presetsOf(view, me, { min, max }).map(({ label, to }) => (
          <button
            key={label}
            type="button"
            aria-disabled={!canPick}
            onClick={() => canPick && setText(String(to))}
          >
            {label}
          </button>
        ))}
      </div>
      <input
        key={`slider ${turnId}`}
        type="range"
        aria-label="Amount, slider"
        disabled={!range}
        min={min}
        max={max}
        value={amount ?? min}
        aria-valuetext={chipsText(amount ?? min)}
        onChange={({ target }) => setText(target.value)}
      />
      <div className="poker-amount">
        <input
          key={turnId}
          aria-label={range ? `Amount, from ${chipsText(min)} to ${chipsText(max)}` : 'Amount'}
          aria-invalid={range !== null && amount === null}
          disabled={!range}
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
        <button type="submit" className="main" aria-disabled={!canBet}>
          {buttonText()}
        </button>
      </div>
    </form>
  );
}
