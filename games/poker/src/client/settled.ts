import { useEffect, useState } from 'react';

/** Longer than a second tap by accident, and than it takes to see that something changed. */
const SETTLE_MS = 500;

/**
 * Whether `what` has been there for a moment. Until then, a tap may have been meant for what was
 * there before, so it does nothing. Use a new text for everything new, and null for nothing.
 */
export function useSettled(what: string | null): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(what), what === null ? 0 : SETTLE_MS);
    return () => clearTimeout(timer);
  }, [what]);
  return what !== null && settled === what;
}
