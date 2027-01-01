import { useEffect, useState } from 'react';

type Status = 'connecting' | 'online' | 'reconnecting';

/** The free hosting plan stops the server when nobody plays. Starting it takes about a minute. */
const WAKING_AFTER_MS = 5_000;
const UNREACHABLE_AFTER_MS = 150_000;

export function statusText(status: Status, waitedMs: number): string {
  if (status === 'online') return 'Server: online';
  if (waitedMs >= UNREACHABLE_AFTER_MS) return 'The server cannot be reached. Trying again…';
  if (waitedMs >= WAKING_AFTER_MS) {
    return 'Waking up the server… This takes about a minute. The page then connects by itself.';
  }
  return status === 'connecting'
    ? 'Connecting to the server…'
    : 'Connection lost. Reconnecting…';
}

/** Give it the status as its key, so the waiting time starts again when that changes. */
export function ConnectionStatus({ status }: { status: Status }) {
  const [waitedMs, setWaitedMs] = useState(0);

  useEffect(() => {
    const timers = [WAKING_AFTER_MS, UNREACHABLE_AFTER_MS].map((ms) =>
      setTimeout(() => setWaitedMs(ms), ms),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <p role="status" className={`muted server ${status}`}>
      {statusText(status, waitedMs)}
    </p>
  );
}
