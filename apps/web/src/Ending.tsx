import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { ResultLook } from '@hub/game-sdk';
import { play, stop, type Tune } from './sound';

interface Props {
  ending: Tune;
  /** What the heading says, which is read aloud. Here it is only for the eye. */
  result: string;
  look: ResultLook;
  /** Whether the focus was on the board when the match ended. */
  boardHadFocus: RefObject<boolean>;
  /** Shows the final board. */
  onClose: () => void;
  /** What can come next. */
  children: ReactNode;
}

const PICTURE: Record<Tune, string> = { won: '🏆', lost: '😔', over: '🏁' };
const CONFETTI = 36;

/** Covers the board when a match has just ended, or is above it if the game wants that. */
export function Ending({ ending, result, look, boardHadFocus, onClose, children }: Props) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void play(ending);
    return stop;
  }, [ending]);
  useEffect(() => {
    // The board loses the focus. Not to the heading, which is read aloud anyway.
    const { activeElement } = document;
    const lost = activeElement === document.body || activeElement?.closest('[inert]');
    const moves = lost || (look.beside && activeElement?.closest('.board'));
    if (boardHadFocus.current && moves) card.current!.focus({ preventScroll: true });
  }, [boardHadFocus, look.beside]);
  return (
    <div className={`ending ${ending} ${look.beside ? 'beside' : ''}`}>
      {ending === 'won' && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: CONFETTI }, (_, i) => (
            <i
              key={i}
              style={{
                // Looks like chance, but is the same every time.
                left: `${(i * 37) % 100}%`,
                animationDelay: `${1000 + ((i * 53) % 900)}ms`,
                background: `hsl(${(i * 67) % 360} 85% 55%)`,
              }}
            />
          ))}
        </div>
      )}
      <div className="ending-card" ref={card} tabIndex={-1} role="group" aria-label="What is next">
        <p className="ending-picture" aria-hidden="true">
          {PICTURE[ending]}
        </p>
        <p className="ending-result" aria-hidden="true">
          {result}
        </p>
        {look.note && <p>{look.note}</p>}
        {children}
        <button type="button" onClick={onClose}>
          {look.beside ? 'Close' : 'See the board'}
        </button>
      </div>
    </div>
  );
}
