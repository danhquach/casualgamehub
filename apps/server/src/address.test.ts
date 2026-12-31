import type { IncomingMessage } from 'node:http';
import { expect, test } from 'vitest';
import { addressOf, widerNetwork } from './address';

const request = (remoteAddress: string | undefined, headers: Record<string, string> = {}) =>
  ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage;

test.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
  ['2001:0DB8:0001:0002::1', '2001:db8:1:2'],
  ['2001:db8::1', '2001:db8:0:0'],
  ['::1', '0:0:0:0'],
  ['fe80::1%eth0', 'fe80:0:0:0'],
  [undefined, ''],
])('%s belongs to %s', (address, expected) => {
  expect(addressOf(request(address))).toBe(expected);
});

test('the wider network is the same for IPv4', () => {
  expect(widerNetwork('203.0.113.7')).toBe('203.0.113.7');
  expect(widerNetwork('2001:db8:1:2')).toBe('2001:db8:1');
});

test('reads the header only when it is configured', () => {
  const forged = request('203.0.113.7', { 'cf-connecting-ip': '198.51.100.1' });
  expect(addressOf(forged)).toBe('203.0.113.7');
  expect(addressOf(forged, 'cf-connecting-ip')).toBe('198.51.100.1');
});

test.each(['', 'unknown', '198.51.100.1, 198.51.100.2', '<b>', '198.51.100.1:80', '__proto__'])(
  'falls back to the connection for the header "%s"',
  (value) => {
    const headers = { 'cf-connecting-ip': value };
    expect(addressOf(request('203.0.113.7', headers), 'cf-connecting-ip')).toBe('203.0.113.7');
  },
);
