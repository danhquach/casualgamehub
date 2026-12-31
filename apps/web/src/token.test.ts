import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const TOKEN = 'AAAAAAAAAAAAAAAAAAAA-_';

beforeEach(() => {
  // Each test starts with a freshly loaded page.
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubStorage(stored: string | null) {
  let value = stored;
  vi.stubGlobal('localStorage', {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  });
}

test('a saved token is loaded after a reload', async () => {
  stubStorage(null);
  const before = await import('./token');
  expect(before.loadToken()).toBeNull();
  before.saveToken(TOKEN);

  vi.resetModules();
  expect((await import('./token')).loadToken()).toBe(TOKEN);
});

test.each(['', 'short', `${TOKEN}A`, `${TOKEN}\n`, '{"__proto__":1}', '<script>alert(1)</script>'])(
  'a stored value that is not a token is ignored: %j',
  async (stored) => {
    stubStorage(stored);
    expect((await import('./token')).loadToken()).toBeNull();
  },
);

test('with storage blocked, the token lasts until the page closes', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  const { loadToken, saveToken } = await import('./token');

  expect(loadToken()).toBeNull();
  saveToken(TOKEN);
  expect(loadToken()).toBe(TOKEN);
  expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
});
