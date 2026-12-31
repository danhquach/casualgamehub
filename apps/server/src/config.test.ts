import { describe, expect, test } from 'vitest';
import { readConfig } from './config';

test('defaults to port 3001 and local development origins', () => {
  expect(readConfig({})).toEqual({
    port: 3001,
    allowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
  });
});

test('reads the port and a comma-separated list of origins', () => {
  expect(
    readConfig({ PORT: '8080', ALLOWED_ORIGINS: 'https://play.example, http://localhost:5173' }),
  ).toEqual({ port: 8080, allowedOrigins: ['https://play.example', 'http://localhost:5173'] });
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
