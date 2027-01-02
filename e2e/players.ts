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
  openPlayers: async ({ browser }, use, testInfo) => {
    const contexts: BrowserContext[] = [];
    const errors: string[] = [];
    const blocked: string[] = [];
    let done = false;

    async function openPlayer(options?: BrowserContextOptions): Promise<Page> {
      const context = await browser.newContext(options);
      contexts.push(context);
      const player = `Player ${contexts.length}`;
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`${player}: ${error.message}`));
      page.on('console', (message) => {
        const text = message.text();
        if (!done && text.includes('Content Security Policy')) blocked.push(`${player}: ${text}`);
      });
      return page;
    }

    await use(async <N extends number>(count: N, options?: BrowserContextOptions) => {
      // One at a time, so player numbers in error messages match the returned order.
      const pages: Page[] = [];
      while (pages.length < count) pages.push(await openPlayer(options));
      return pages as Players<N>;
    });

    done = true;
    await Promise.all(contexts.map((context) => context.close()));
    // Playwright styles the page for its last screenshots, which the policy stops in WebKit.
    // When the test failed, one of them was taken before `done`.
    if (testInfo.status === testInfo.expectedStatus) errors.push(...blocked);
    expect(errors, 'uncaught page errors').toEqual([]);
  },
});

/** From the home page to a new room of a game. */
export async function createRoom(page: Page, game = 'Sea Battle'): Promise<void> {
  await page.getByRole('link', { name: game }).click();
  await page.getByRole('button', { name: 'Create a room' }).click();
  // So the address is the link to the room.
  await expect(page).toHaveURL(/#\/r\//);
}

/** Goes to the next control. In Safari on a Mac, Tab alone skips buttons unless a setting is on. */
export async function pressTab(page: Page): Promise<void> {
  const isSafari = page.context().browser()!.browserType().name() === 'webkit';
  await page.keyboard.press(isSafari && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
}

export { expect };

/**
 * Call it during a match. What it returns waits for the result, and tells how many milliseconds
 * after the end of the match it covered the game.
 */
export async function timeToResult(page: Page): Promise<() => Promise<number>> {
  const time = await page.evaluateHandle(() => {
    let over = 0;
    const result = new Promise<number>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!over && document.querySelector('.board[inert]')) over = performance.now();
        if (!document.querySelector('.ending')) return;
        observer.disconnect();
        resolve(performance.now() - over);
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    return { result };
  });
  return () => time.evaluate(({ result }) => result);
}
