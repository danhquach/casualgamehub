import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { Log, withoutTokens } from './log';

function logTo(lines: string[]) {
  return new Log((line) => lines.push(line));
}

test('every event is one line of JSON', () => {
  const lines: string[] = [];
  const log = logTo(lines);
  log.info('match started', { game: 'poker' });
  const error = new Error('no');
  log.with({ room: 'BCDFGH' }).with({ match: '1' }).error('match failed', { error });

  const [first, second] = lines.map((line) => JSON.parse(line) as Record<string, string>);
  expect(first).toEqual({
    time: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    level: 'info',
    event: 'match started',
    game: 'poker',
  });
  const failed = { level: 'error', event: 'match failed', room: 'BCDFGH', match: '1' };
  expect(second).toMatchObject(failed);
  expect(second!.error).toMatch(/^Error: no\n +at /);
});

test('text cannot add a line or hide something', () => {
  const lines: string[] = [];
  const hostile = 'a\n{"level":"info"}\r\u{1b}[2J\u{202e}\u{200b}\u{2028}é😀"';
  logTo(lines).info('x', { hostile });
  expect(lines[0]).toMatch(/^[ -~]+$/);
  expect(JSON.parse(lines[0]!)).toMatchObject({ hostile });
});

test('logs an error that has no text', () => {
  const lines: string[] = [];
  const error = Object.assign(Object.create(null) as object, { value: 1n });
  logTo(lines).error('match failed', { error });
  expect(JSON.parse(lines[0]!)).toMatchObject({ error: '(cannot be shown)' });
});

test.each([[1n], [Object.assign({}, { toString: () => 'odd' })], [undefined]])(
  'logs whatever a game throws: %s',
  (error) => {
    const cycle: Record<string, unknown> = { error };
    cycle.self = cycle;
    const lines: string[] = [];
    logTo(lines).with({ room: 'BCDFGH' }).error('match failed', { error, cycle });
    expect(JSON.parse(lines[0]!)).toMatchObject({ room: 'BCDFGH', error: String(error) });
  },
);

test('counts errors by event, also those of other fields', () => {
  const log = logTo([]);
  log.info('a');
  log.error('a');
  log.with({ room: 'BCDFGH' }).error('a');
  log.error('b');
  expect(log.errorCounts()).toEqual({ a: 2, b: 1 });
});

test('tokens are taken out of text', () => {
  const token = randomBytes(16).toString('base64url');
  expect(withoutTokens(`Error: "${token}" at /${token}/x?t=${token}`)).toBe(
    'Error: "[token]" at /[token]/x?t=[token]',
  );
  for (const start of ['?t=%22', 'token%3D', '\\u0022', '\\n']) {
    expect(withoutTokens(`${start}${token}`)).toBe(`${start}[token]`);
  }
  const text = 'TypeError: x is not a function\n at https://play.example/index-Cx8_abcd.js:1:22';
  expect(withoutTokens(text)).toBe(text);
});
