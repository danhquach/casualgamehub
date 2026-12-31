import { MAX_REPORT_LENGTH } from '@hub/protocol';
import { loadToken } from './token';

/** The same broken thing can fail again and again. */
const MAX_REPORTS = 5;

const reported = new Set<string>();
/** Errors from before there was a connection. */
let waiting: string[] = [];
let sender: ((error: string) => void) | null = null;

/** Tells the server about an error in this page, once. */
export function report(error: unknown): void {
  // Browser extensions and other sites can fail with anything else.
  if (!(error instanceof Error)) return;
  const { name, message, stack = '' } = error;
  // Only Chrome puts the message in the stack.
  const start = `${name}: ${message}`;
  const all = stack.startsWith(start) ? stack : `${start}\n${stack}`;
  const text = all.replaceAll(loadToken() || '[token]', '[token]').slice(0, MAX_REPORT_LENGTH);
  if (reported.has(text) || reported.size >= MAX_REPORTS) return;
  reported.add(text);
  if (sender) sender(text);
  else waiting.push(text);
}

/** Null while there is no connection. */
export function sendReportsWith(next: ((error: string) => void) | null): void {
  sender = next;
  if (!next) return;
  for (const text of waiting) next(text);
  waiting = [];
}

/** Everything that nobody catches. */
export function reportUncaught(): void {
  addEventListener('error', ({ error }) => report(error));
  addEventListener('unhandledrejection', ({ reason }) => report(reason));
}
