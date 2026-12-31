import { expect, test } from 'vitest';
import { seededRng, strongRng } from './rng';

const draw = (rng = strongRng(), max = 1000, count = 200) =>
  Array.from({ length: count }, () => rng.int(max));

test('the same seed gives the same numbers, another seed others', () => {
  expect(draw(seededRng('a'))).toEqual(draw(seededRng('a')));
  expect(draw(seededRng('a'))).not.toEqual(draw(seededRng('b')));
});

test('strong streams differ every time', () => {
  expect(draw()).not.toEqual(draw());
});

test('numbers are whole, in range and evenly spread', () => {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const value of draw(seededRng('dice'), 6, 60_000)) counts[value]!++;
  expect(counts).toHaveLength(6);
  for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(500);
});

test('a range that does not divide 2^32 is not biased towards small numbers', () => {
  // Without skipping, the lowest third would come up half the time.
  const max = 3 * 2 ** 30;
  const low = draw(seededRng('bias'), max, 30_000).filter((value) => value < 2 ** 30).length;
  expect(Math.abs(low - 10_000)).toBeLessThan(500);
});

test.each([0, -1, 1.5, NaN, Infinity, 2 ** 32 + 1])('int(%s) is refused', (max) => {
  expect(() => strongRng().int(max)).toThrow(RangeError);
});

test('the ends of the range work', () => {
  expect(strongRng().int(1)).toBe(0);
  expect(strongRng().int(2 ** 32)).toBeLessThan(2 ** 32);
});
