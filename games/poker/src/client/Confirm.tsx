import { useEffect, useId, useRef } from 'react';
import { useSettled } from './settled.ts';

interface Props {
  text: string;
  /** What the button says that does it. */
  yes: string;
  active: boolean;
  onYes: () => void;
  onNo: () => void;
}

/** Asks before a move that is often a mistake. The time of the turn goes on. */
export function Confirm({ text, yes, active, onYes, onNo }: Props) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // The second of two fast taps does not answer it.
  const canAnswer = useSettled(text) && active;
  useEffect(() => {
    // On the question and not on a button, so a key that is pressed twice does not answer it.
    box.current!.focus({ preventScroll: true });
    box.current!.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div
      className="poker-confirm"
      role="alertdialog"
      aria-labelledby={id}
      tabIndex={-1}
      ref={box}
      onKeyDown={({ key }) => key === 'Escape' && onNo()}
    >
      <p id={id}>
        <strong>{text}</strong>
      </p>
      <button type="button" onClick={onNo}>
        Go back
      </button>
      <button
        type="button"
        className="main"
        aria-disabled={!canAnswer}
        onClick={() => canAnswer && onYes()}
      >
        {yes}
      </button>
    </div>
  );
}
