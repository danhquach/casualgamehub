import { MAX_REPORT_LENGTH } from '@hub/protocol';
import { beforeEach, expect, test, vi } from 'vitest';

let reports: typeof import('./report');

// Each test is a new page.
beforeEach(async () => {
  vi.resetModules();
  reports = await import('./report');
});

test('sends the message and the stack, once', () => {
  const send = vi.fn();
  reports.sendReportsWith(send);
  const error = new TypeError('no');
  reports.report(error);
  reports.report(error);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^TypeError: no\n +at /));
});

test('adds the message to a stack without it', () => {
  const send = vi.fn();
  reports.sendReportsWith(send);
  const stack = 'play@https://play.example/index.js:1:2';
  reports.report(Object.assign(new Error('no'), { stack }));
  expect(send).toHaveBeenCalledWith(`Error: no\n${stack}`);
});

test('waits for a connection', () => {
  reports.report(new Error('early'));
  const send = vi.fn();
  reports.sendReportsWith(send);
  expect(send).toHaveBeenCalledTimes(1);
  reports.sendReportsWith(null);
  reports.report(new Error('offline'));
  expect(send).toHaveBeenCalledTimes(1);
  reports.sendReportsWith(send);
  expect(send).toHaveBeenLastCalledWith(expect.stringContaining('offline'));
  expect(send).toHaveBeenCalledTimes(2);
});

test('takes out the token, also at the end of a long text', () => {
  const token = 'abcdefghijklmnopqrstuv';
  vi.stubGlobal('localStorage', { getItem: () => token });
  const send = vi.fn();
  reports.sendReportsWith(send);
  const start = 'x'.repeat(MAX_REPORT_LENGTH - 28);
  reports.report(new Error(`${start}${token}`));
  vi.unstubAllGlobals();
  const [text] = send.mock.calls[0] as [string];
  expect(text.startsWith(`Error: ${start}[token]`)).toBe(true);
  expect(text).not.toContain(token.slice(0, 5));
});

test('hears about everything that nobody catches', () => {
  const page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  reports.reportUncaught();
  vi.unstubAllGlobals();
  const send = vi.fn();
  reports.sendReportsWith(send);
  const error = Object.assign(new Event('error'), { error: new Error('thrown') });
  page.dispatchEvent(error);
  const reason = new Error('rejected');
  page.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
  expect(send.mock.calls.map(([text]) => String(text).split('\n')[0])).toEqual([
    'Error: thrown',
    'Error: rejected',
  ]);
});

test('has limits', () => {
  const send = vi.fn();
  reports.sendReportsWith(send);
  reports.report('text');
  reports.report(null);
  expect(send).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) reports.report(new Error(`${i}${'x'.repeat(5000)}`));
  expect(send).toHaveBeenCalledTimes(5);
  for (const [text] of send.mock.calls) expect(text).toHaveLength(MAX_REPORT_LENGTH);
});
