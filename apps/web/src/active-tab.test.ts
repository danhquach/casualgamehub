import { afterEach, beforeEach, expect, test, vi } from 'vitest';

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    clear: () => values.clear(),
  };
}

/** A tab is its own copy of the module; storage is shared. */
function openTab() {
  vi.resetModules();
  return import('./active-tab');
}

test('the tab that claimed last owns the player', async () => {
  const [a, b] = [await openTab(), await openTab()];
  a.claimPlayer();
  expect(a.ownsPlayer()).toBe(true);
  b.claimPlayer();
  expect([a.ownsPlayer(), b.ownsPlayer()]).toEqual([false, true]);
  a.claimPlayer();
  expect([a.ownsPlayer(), b.ownsPlayer()]).toEqual([true, false]);
});

test('clearing storage does not lock the player out', async () => {
  const tab = await openTab();
  tab.claimPlayer();
  localStorage.clear();
  expect(tab.ownsPlayer()).toBe(true);
});

test.each(['getItem', 'setItem'])('a blocked %s does not lock the player out', async (method) => {
  const blocked = () => {
    throw new Error('blocked');
  };
  localStorage.setItem('hub.tab', 'another tab');
  vi.stubGlobal('localStorage', { ...localStorage, [method]: blocked });
  const tab = await openTab();
  tab.claimPlayer();
  expect(tab.ownsPlayer()).toBe(true);
});
