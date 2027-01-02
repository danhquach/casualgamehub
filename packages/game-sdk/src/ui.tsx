import { useEffect, useReducer, useState, type ReactNode, type Ref } from 'react';
import type { GameClientProps } from './client.ts';
import './ui.css';

/** Parts that most screens need. */

interface TimeLeftProps {
  /** What ends then. */
  label?: string;
  endsAt: number;
  now: GameClientProps<unknown, unknown>['now'];
}

/** Counts down to a deadline. */
export function TimeLeft({ label = 'Time left', endsAt, now }: TimeLeftProps) {
  const [, update] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        update();
        wait();
      }, untilNextSecond(endsAt - now()));
    };
    wait();
    return () => clearTimeout(timer);
  }, [endsAt, now]);
  return <p role="timer">{label}: {timeText(endsAt - now())}</p>;
}

interface TurnSignProps extends Pick<GameClientProps<unknown, unknown>, 'now'> {
  /** To give it the focus when the button that had it is gone. */
  ref?: Ref<HTMLDivElement>;
  /** Who has the turn, such as the avatar of a player. Only for the eye. */
  icon?: ReactNode;
  /** Behind the icon. */
  color?: string;
  /** Whether the viewer has to do something now. */
  act: boolean;
  /** Null if there is no deadline. */
  endsAt: number | null;
  timeLabel?: string;
  /** What happens now, in words. Changes are read aloud. */
  children: ReactNode;
}

/** Above the board: whose turn it is and the time left. Stands out when the viewer has to act. */
export function TurnSign(props: TurnSignProps) {
  const { ref, icon, color, act, endsAt, timeLabel, now, children } = props;
  return (
    <div className={`turn-sign ${act ? 'act' : ''}`} ref={ref} tabIndex={-1}>
      {icon && (
        <span className="turn-sign-icon" style={{ background: color }} aria-hidden>
          {icon}
        </span>
      )}
      <div aria-live="polite">{children}</div>
      {endsAt !== null && <TimeLeft label={timeLabel} endsAt={endsAt} now={now} />}
    </div>
  );
}

type Point = readonly [x: number, y: number];

/** The middle of an element on the screen. */
export function middleOf(element: Element): Point {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
}

/**
 * Lets something fly between two places on the screen. `sky` covers the game, and `look` is the
 * class of what flies. Only for the eye, and not for who wants less motion.
 */
export function fly(
  sky: HTMLElement,
  look: string,
  from: Point,
  to: Point,
  { duration, delay = 0 }: { duration: number; delay?: number },
) {
  // Nothing moves in a hidden tab, so everything would fly at once when it is back.
  if (document.hidden) return;
  const { left, top } = sky.getBoundingClientRect();
  const thing = document.createElement('i');
  thing.className = look;
  sky.append(thing);
  const at = ([x, y]: Point, scale: number) =>
    `translate(${x - left}px, ${y - top}px) translate(-50%, -50%) scale(${scale})`;
  const frames = [{ transform: at(from, 1) }, { transform: at(to, 0.6) }];
  thing.animate(frames, { duration, delay, easing: 'ease-in', fill: 'backwards' }).onfinish = () =>
    thing.remove();
}

/** Until the text of the time left changes, and a bit. So two of them on a page never differ. */
export const untilNextSecond = (milliseconds: number) =>
  ((((milliseconds % 1000) + 1000) % 1000) || 1000) + 20;

/** For example "1:05". */
export function timeText(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Lets the last move be seen for a moment before the result covers it. Not if the match was over
 * before the page was opened.
 */
export function useLastMove(
  holdResult: GameClientProps<unknown, unknown>['holdResult'],
  over: boolean,
  milliseconds: number,
) {
  const [wasOver] = useState(over);
  const [seen, setSeen] = useState(false);
  const hold = over && !wasOver && !seen;
  useEffect(() => {
    if (!hold) return;
    holdResult(true);
    const timer = setTimeout(() => setSeen(true), milliseconds);
    return () => {
      clearTimeout(timer);
      holdResult(false);
    };
  }, [hold, holdResult, milliseconds]);
}

/**
 * Sends actions, and tells why the last one did not work, until `turn` changes. Use anything for
 * `turn` that is new in every turn, such as when it ends.
 */
export function useAct<Action>(send: GameClientProps<unknown, Action>['send'], turn: unknown) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<{ reason: string } | null>(null);
  // Shown until the next turn after it came, which can be later than the turn of the action.
  const [shown, setShown] = useState({ refusal, turn });
  if (shown.refusal !== refusal) setShown({ refusal, turn });

  /** Whether it worked. */
  async function act(action: Action): Promise<boolean> {
    setSending(true);
    // Also makes a screen reader read the same reason again.
    setRefusal(null);
    const result = await send(action);
    setSending(false);
    if (!result.ok) setRefusal({ reason: result.reason });
    return result.ok;
  }

  return {
    act,
    sending,
    /** Null if there is nothing to show. */
    refusal: shown.turn === turn ? (shown.refusal?.reason ?? null) : null,
  };
}
