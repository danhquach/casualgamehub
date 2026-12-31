import { expect, test } from 'vitest';
import { statusText } from './ConnectionStatus';

test.each([
  ['connecting', 0, 'Connecting to the server…'],
  ['connecting', 5_000, 'Waking up the server…'],
  ['connecting', 150_000, 'The server cannot be reached.'],
  ['reconnecting', 0, 'Connection lost. Reconnecting…'],
  ['reconnecting', 5_000, 'Waking up the server…'],
  ['reconnecting', 150_000, 'The server cannot be reached.'],
  ['online', 150_000, 'Server: online'],
] as const)('%s for %d ms: %s', (status, waitedMs, text) => {
  expect(statusText(status, waitedMs)).toContain(text);
});
