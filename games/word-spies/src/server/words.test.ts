import { expect, test } from 'vitest';
import { words } from './words';

test('there are at least 400 words, all different', () => {
  expect(words.length).toBeGreaterThanOrEqual(400);
  expect(new Set(words).size).toBe(words.length);
});

test('every word is 3 to 8 lower-case letters', () => {
  expect(words.filter((word) => !/^[a-z]{3,8}$/.test(word))).toEqual([]);
});
