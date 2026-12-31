import { describe, expect, test } from 'vitest';
import { readConfig } from './config';

test('defaults to port 3001 and local development origins', () => {
  expect(readConfig({})).toEqual({
    port: 3001,
    allowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
    version: 'dev',
    clientIpHeader: undefined,
    limitAddresses: true,
    shutdownMs: 0,
  });
});

test('reads the port and a comma-separated list of origins', () => {
  expect(
    readConfig({ PORT: '8080', ALLOWED_ORIGINS: 'https://play.example, http://localhost:5173' }),
  ).toMatchObject({ port: 8080, allowedOrigins: ['https://play.example', 'http://localhost:5173'] });
});

test('reads what the hosting service sets', () => {
  const env = { RENDER_GIT_COMMIT: 'abc123', CLIENT_IP_HEADER: 'CF-Connecting-IP' };
  expect(readConfig(env)).toMatchObject({ version: 'abc123', clientIpHeader: 'cf-connecting-ip' });
});

test.each(['X-Forwarded-For', 'a b', 'x:y'])('refuses "%s" for the address', (value) => {
  expect(() => readConfig({ CLIENT_IP_HEADER: value })).toThrow('CLIENT_IP_HEADER');
});

test('address limits are only off when that is asked for exactly', () => {
  expect(readConfig({ ADDRESS_LIMITS: 'off' }).limitAddresses).toBe(false);
  expect(readConfig({ ADDRESS_LIMITS: 'on' }).limitAddresses).toBe(true);
  expect(() => readConfig({ ADDRESS_LIMITS: 'no' })).toThrow('ADDRESS_LIMITS');
});

test('reads how long a stop can take', () => {
  expect(readConfig({ SHUTDOWN_SECONDS: '285' }).shutdownMs).toBe(285_000);
  for (const value of ['-1', '1.5', '5m', '1000', ' ']) {
    expect(() => readConfig({ SHUTDOWN_SECONDS: value })).toThrow('SHUTDOWN_SECONDS');
  }
});

test('treats empty values as not set', () => {
  expect(readConfig({ PORT: '', ALLOWED_ORIGINS: '' })).toEqual(readConfig({}));
});

test.each(['0', '65536', '-1', '80.5', 'http', '0x50', ' '])('refuses the port "%s"', (value) => {
  expect(() => readConfig({ PORT: value })).toThrow('PORT');
});

describe('refuses origins a browser would never send', () => {
  test.each([
    '*',
    'null',
    'play.example',
    'https://play.example/',
    'https://play.example/path',
    'https://*.example/',
    'file:///tmp',
    'https://play.example,',
  ])('%s', (value) => {
    expect(() => readConfig({ ALLOWED_ORIGINS: value })).toThrow('ALLOWED_ORIGINS');
  });
});
