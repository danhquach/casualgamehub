import type { View } from '../view.ts';
import { Sign } from './Sign.tsx';
import { KIND_TEXT } from './text.ts';

interface Props {
  cards: View['cards'];
  /** The card the player chose but did not reveal yet. */
  chosen: number | null;
  /** Null for who never guesses. */
  onChoose: ((card: number) => void) | null;
  /** False while it is not the player's turn. */
  active: boolean;
}

/** The words, with who is behind them as far as this player may know. */
export function Board({ cards, chosen, onChoose, active }: Props) {
  return (
    <ul className="word-spies-board" aria-label="Words">
      {cards.map(({ word, revealed, kind }, i) => {
        const content = (
          <>
            <span className="word-spies-word">{word}</span>
            {kind && (
              <span className="word-spies-kind">
                <Sign kind={kind} /> {revealed && '✓ '}
                {KIND_TEXT[kind]}
              </span>
            )}
          </>
        );
        const style = `word-spies-card ${kind ?? ''} ${revealed ? 'revealed' : ''}`;
        return (
          <li key={word}>
            {onChoose ? (
              // Always the same button and never `disabled`, so it keeps the focus.
              <button
                type="button"
                className={style}
                aria-pressed={i === chosen}
                aria-disabled={!active || revealed}
                onClick={() => active && !revealed && onChoose(i)}
              >
                {content}
              </button>
            ) : (
              <div className={style}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
