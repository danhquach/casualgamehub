import { expect, test } from 'vitest';
import { manifest } from './fixtures/counter';
import { defaultConfig, readConfig } from './manifest';

test('the default config is valid', () => {
  expect(defaultConfig(manifest)).toEqual({ target: 10 });
  expect(readConfig(manifest, defaultConfig(manifest))).toEqual({ target: 10 });
});

test.each<[string, unknown]>([
  ['nothing', {}],
  ['null', null],
  ['undefined', undefined],
  ['text', 'target'],
  ['a list', [10]],
  ['a value that is not an option', { target: 11 }],
  ['the right value as text', { target: '10' }],
  ['another key', { goal: 10 }],
  ['an extra key', { target: 10, admin: 1 }],
  ['an extra __proto__ key', JSON.parse('{"target":10,"__proto__":1}')],
  ['only an inherited key', Object.create({ target: 10 })],
])('a config with %s is refused', (_, input) => {
  expect(readConfig(manifest, input)).toBeNull();
});
