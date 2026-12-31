import { useEffect, useReducer, useState } from 'react';
import type { GameClientProps } from './client.ts';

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
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, []);
  return <p role="timer">{label}: {timeText(endsAt - now())}</p>;
}

/** For example "1:05". */
export function timeText(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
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
