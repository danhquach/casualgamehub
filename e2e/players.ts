import {
  test as base,
  expect,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';

/** Exactly N pages when N is a literal, so `const [a, b] = await openPlayers(2)` is type-safe. */
type Players<N extends number, T extends Page[] = []> = number extends N
  ? Page[]
  : T['length'] extends N
    ? T
    : Players<N, [...T, Page]>;

interface Fixtures {
  /**
   * Opens N players, each in their own browser context, so they share no
   * storage or cookies. Can be called again for players who join later.
   * `options` are for the browser, such as the size of a phone.
   * The test fails if any player's page throws an uncaught error, or tries to load something that
   * its content security policy does not allow.
   */
  openPlayers: <N extends number>(
    count: N,
    options?: BrowserContextOptions,
  ) => Promise<Players<N>>;
}

export const test = base.extend<Fixtures>({
  openPlayers: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    const errors: string[] = [];

    async function openPlayer(options?: BrowserContextOptions): Promise<Page> {
      const context = await browser.newContext(options);
      contexts.push(context);
      const player = `Player ${contexts.length}`;
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`${player}: ${error.message}`));
      page.on('console', (message) => {
        const text = message.text();
        if (text.includes('Content Security Policy')) errors.push(`${player}: ${text}`);
      });
      return page;
    }

    await use(async <N extends number>(count: N, options?: BrowserContextOptions) => {
      // One at a time, so player numbers in error messages match the returned order.
      const pages: Page[] = [];
      while (pages.length < count) pages.push(await openPlayer(options));
      return pages as Players<N>;
    });

    await Promise.all(contexts.map((context) => context.close()));
    expect(errors, 'uncaught page errors').toEqual([]);
  },
});

export { expect };
