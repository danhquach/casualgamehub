import { expect, test } from 'vitest';
import { RateLimiter } from './rate-limiter';

test('allows a burst, then refills at the given rate up to the burst size', () => {
  let now = 0;
  const limiter = new RateLimiter({ burst: 2, perSecond: 10 }, () => now);
  const take = (n: number) => Array.from({ length: n }, () => limiter.take());

  expect(take(3)).toEqual([true, true, false]);
  now += 50;
  expect(limiter.take()).toBe(false);
  now += 75;
  expect(take(2)).toEqual([true, false]);
  now += 60_000;
  expect(take(3)).toEqual([true, true, false]);
});
