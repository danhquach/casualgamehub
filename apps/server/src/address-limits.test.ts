import { expect, test } from 'vitest';
import { AddressLimits } from './address-limits';

const LIMITS = {
  total: 5,
  perAddress: 3,
  connects: { burst: 4, perSecond: 1 },
  rooms: { burst: 2, perSecond: 1 },
  passwords: { burst: 2, perSecond: 0.1 },
  reports: { burst: 1, perSecond: 0.01 },
};

function setup() {
  let now = 0;
  const limits = new AddressLimits(LIMITS, () => now);
  return { limits, wait: (seconds: number) => (now += seconds * 1000) };
}

test('caps open connections per address and in total', () => {
  const { limits } = setup();
  const tries = ['a', 'a', 'a', 'a', 'b', 'b', 'c'].map((address) => limits.connect(address));
  expect(tries).toEqual([true, true, true, false, true, true, false]);
  limits.disconnect('a');
  expect(limits.connect('c')).toBe(true);
});

test('limits new connections per address, also when they are closed at once', () => {
  const { limits, wait } = setup();
  const reconnect = () => {
    const allowed = limits.connect('a');
    if (allowed) limits.disconnect('a');
    return allowed;
  };
  expect(Array.from({ length: 6 }, reconnect)).toEqual([true, true, true, true, false, false]);
  expect(limits.connect('b')).toBe(true);
  wait(1);
  expect([reconnect(), reconnect()]).toEqual([true, false]);
});

test('many IPv6 networks of one customer share a wider limit', () => {
  const limits = new AddressLimits({ ...LIMITS, total: 100 }, () => 0);
  const open = (network: string) => limits.connect(network);
  const own = Array.from({ length: 20 }, (_, i) => `2001:db8:1:${i}`);
  expect(own.map(open).filter(Boolean)).toHaveLength(9);
  expect(own.map((network) => limits.takeRoom(network)).filter(Boolean)).toHaveLength(6);
  expect(open('2001:db8:2:0')).toBe(true);

  limits.disconnect(own[0]!);
  expect(open(own[0]!)).toBe(true);
  expect(open(own[0]!)).toBe(false);
});

test('limits rooms per address, across connections', () => {
  const { limits } = setup();
  limits.connect('a');
  expect([limits.takeRoom('a'), limits.takeRoom('a'), limits.takeRoom('a')]).toEqual([
    true,
    true,
    false,
  ]);
  limits.disconnect('a');
  limits.connect('a');
  expect(limits.takeRoom('a')).toBe(false);
  expect(limits.takeRoom('b')).toBe(true);
});

test('limits passwords per address, across connections, and does not forget them early', () => {
  const { limits, wait } = setup();
  const tries = (count: number) => {
    limits.connect('a');
    const allowed = Array.from({ length: count }, () => limits.takePassword('a'));
    limits.disconnect('a');
    return allowed;
  };
  expect(tries(3)).toEqual([true, true, false]);
  wait(5);
  expect(tries(1)).toEqual([false]);
  wait(5);
  expect(tries(2)).toEqual([true, false]);
  expect(limits.takePassword('b')).toBe(true);
});

test('limits reports of errors per address, across connections', () => {
  const { limits, wait } = setup();
  limits.connect('a');
  expect([limits.takeReport('a'), limits.takeReport('a')]).toEqual([true, false]);
  limits.disconnect('a');
  limits.connect('a');
  expect(limits.takeReport('a')).toBe(false);
  expect(limits.takeReport('b')).toBe(true);
  limits.disconnect('a');
  // Its other limits are full again, but forgetting it now would allow more reports.
  wait(61);
  limits.connect('b');
  expect(limits.takeReport('a')).toBe(false);
  wait(100);
  expect(limits.takeReport('a')).toBe(true);
});

test('forgets addresses that are gone, but not the ones still connected', () => {
  const { limits, wait } = setup();
  for (let i = 0; i < 100; i++) {
    limits.connect(`gone ${i}`);
    limits.disconnect(`gone ${i}`);
  }
  limits.connect('here');
  wait(61);
  limits.connect('new');
  expect(limits.size).toBe(2);
});
