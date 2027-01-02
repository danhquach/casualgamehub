import { useEffect, useRef, type ReactNode } from 'react';
import { play, stop, type Tune } from './sound';

interface Props {
  ending: Tune;
  /** What the heading says, which is read aloud. Here it is only for the eye. */
  result: string;
  /** Shows the final board. */
  onClose: () => void;
  /** What can come next. */
  children: ReactNode;
}

const PICTURE: Record<Tune, string> = { won: '🏆', lost: '😔', over: '🏁' };
const CONFETTI = 36;

/** Covers the board when a match has just ended. */
export function Ending({ ending, result, onClose, children }: Props) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void play(ending);
    return stop;
  }, [ending]);
  useEffect(() => {
    // The board loses the focus. Not to the heading, which is read aloud anyway.
    if (document.activeElement?.closest('[inert]')) card.current!.focus({ preventScroll: true });
  }, []);
  return (
    <div className={`ending ${ending}`}>
      {ending === 'won' && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: CONFETTI }, (_, i) => (
            <i
              key={i}
              style={{
                // Looks like chance, but is the same every time.
                left: `${(i * 37) % 100}%`,
                animationDelay: `${600 + ((i * 53) % 900)}ms`,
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
        {children}
        <button type="button" onClick={onClose}>
          See the board
        </button>
      </div>
    </div>
  );
}
