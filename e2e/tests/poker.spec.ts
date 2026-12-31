import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../players';

const PHONE_WIDTHS = [360, 320];

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const tiles = (page: Page) => page.locator('.poker-seat');
const myCards = (page: Page) => page.getByRole('list', { name: 'Your cards' }).getByRole('img');
const board = (page: Page) =>
  page.getByRole('list', { name: 'Cards on the table' }).getByRole('img');
const namesOf = (cards: Locator) =>
  cards.evaluateAll((all) => all.map((card) => card.getAttribute('aria-label')));
const amount = (page: Page) => page.getByRole('textbox', { name: /^Amount/ });
const slider = (page: Page) => page.getByRole('slider');

/** The first player makes a room and starts a match, the others join. */
async function start(pages: Page[], time = '1 minute') {
  const [host, ...guests] = pages;
  await host!.goto('./');
  await button(host!, 'Create a room').click();
  await host!.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Poker');
  await host!.getByLabel('Time for each turn').selectOption(time);
  for (const guest of guests) await guest.goto(host!.url());
  const players = host!.getByRole('list', { name: 'Players' }).getByRole('listitem');
  await expect(players).toHaveCount(pages.length);
  await button(host!, 'Start').click();
  for (const page of pages) await expect(tiles(page)).toHaveCount(pages.length);
}

/** The page of the player whose turn it is. */
async function onTurn(pages: Page[]): Promise<Page> {
  let found: Page | undefined;
  await expect(async () => {
    for (const page of pages) {
      if (await page.getByText('Your turn.').isVisible()) found = page;
    }
    expect(found).toBeDefined();
  }).toPass();
  return found!;
}

test('three players: a timeout, a reload, and a hand with a side pot', async ({ openPlayers }) => {
  test.setTimeout(90_000);
  const pages = await openPlayers(3);
  await start(pages, '20 seconds');
  await expect(pages[0].getByText('Play chips only, with no cash value.')).toBeVisible();

  // Everyone sees their own two cards only.
  for (const page of pages) {
    await expect(myCards(page)).toHaveCount(2);
    await expect(page.getByRole('img', { name: 'Two hidden cards' })).toHaveCount(2);
  }

  // The first one does nothing until the time is up, and folds.
  const slow = await onTurn(pages);
  await expect(tiles(slow).filter({ hasText: 'Folded' })).toHaveCount(1, { timeout: 25_000 });
  await button(await onTurn(pages.filter((page) => page !== slow)), 'Fold').click();
  // The half of the big blind that nobody called goes back.
  await expect(slow.getByText(/ wins 20\.$/)).toBeVisible();

  // Now all three have a different number of chips.
  await expect(slow.getByText('Hand 2.')).toBeVisible({ timeout: 10_000 });
  const first = await onTurn(pages);
  // Someone else reloads, so the time of the turn goes on.
  const other = pages.find((page) => page !== first)!;
  const before = await namesOf(myCards(other));
  await other.reload();
  await expect(myCards(other)).toHaveCount(2);
  expect(await namesOf(myCards(other))).toEqual(before);

  await button(first, 'All in').click();
  await button(first, /^All in: /).click();
  for (let i = 0; i < 2; i++) {
    const next = await onTurn(pages.filter((page) => page !== first));
    const raise = button(next, 'All in');
    if (await raise.isVisible()) {
      await raise.click();
      await button(next, /^All in: /).click();
    } else await button(next, /^Call /).click();
    await expect(next.getByText('Your turn.')).toHaveCount(0);
  }
  for (const page of pages) {
    const pots = page.getByRole('list', { name: 'Pots' }).getByRole('listitem');
    await expect(pots).toHaveText([/^Main pot: 5,970, won by /, /^Side pot: 20, won by /]);
    await expect(board(page)).toHaveCount(5);
    // Everyone was all in, so everyone shows.
    await expect(page.getByRole('img', { name: 'Two hidden cards' })).toHaveCount(0);
  }

  // The last one at the table wins.
  await button(pages[1], 'Leave room').click();
  await button(pages[2], 'Leave room').click();
  await expect(pages[0].getByRole('heading', { name: /won[.!]$/ })).toBeVisible();
  const standings = pages[0].getByRole('region', { name: 'Final standings' }).getByRole('listitem');
  await expect(standings).toHaveCount(3);
  await expect(standings.first()).toContainText('1st place');
});

test('an amount that is not allowed cannot be bet', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  const actions: string[] = [];
  for (const page of pages) {
    page.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        if (String(payload).includes('"action"')) actions.push(String(payload));
      }),
    );
  }
  await start(pages);
  const page = await onTurn(pages);
  const submit = page.locator('.poker-amount button');
  for (const text of ['39', '2001', '-50', '50.5', 'abc', '']) {
    await amount(page).fill(text);
    await expect(submit).toHaveText('From 40 to 2,000');
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await amount(page).press('Enter');
    await submit.click({ force: true });
  }
  expect(actions).toEqual([]);

  // The slider, the field and the presets show the same amount.
  await slider(page).press('Home');
  await slider(page).press('ArrowRight');
  await expect(amount(page)).toHaveValue('41');
  await button(page, 'Pot').click();
  await expect(slider(page)).toHaveValue('60');
  await amount(page).fill('50');
  await expect(slider(page)).toHaveValue('50');
  await amount(page).press('Enter');
  await expect.poll(() => actions.length).toBe(1);
  // The field is gone, so the focus is on what happens now.
  await expect(page.locator(':focus')).toContainText('Waiting for');
  await expect(tiles(page).filter({ hasText: 'Bet 50' })).toHaveCount(1);

  const other = await onTurn(pages);
  expect(other).not.toBe(page);
  await button(other, 'Call 30').click();
  await expect(board(other)).toHaveCount(3);
  await expect(other.getByText('Pot: 100')).toBeVisible();
});

test('eight players on small phones', async ({ openPlayers }) => {
  test.setTimeout(90_000);
  const viewport = { width: PHONE_WIDTHS[0]!, height: 640 };
  const pages = await openPlayers(8, { viewport, hasTouch: true, isMobile: true });
  // The widest name there can be.
  await pages[0].goto('./');
  await button(pages[0], 'Change name').tap();
  await pages[0].getByLabel('Your name').fill('W'.repeat(20));
  await button(pages[0], 'Save').tap();
  await expect(button(pages[0], 'Change name')).toBeVisible();
  await start(pages);
  const page = await onTurn(pages);
  // Some systems have fonts as wide as this one.
  await page.locator('body').evaluate((body) => {
    body.style.fontFamily = 'Verdana, "DejaVu Sans"';
  });
  for (const width of PHONE_WIDTHS) {
    await page.setViewportSize({ width, height: 568 });
    const total = await page.locator('html').evaluate((html) => html.scrollWidth);
    expect(total).toBeLessThanOrEqual(width);
    // Whatever the player looks at, their cards and all controls are in sight.
    for (const target of [page.getByText('Your turn.'), tiles(page).nth(3)]) {
      await target.scrollIntoViewIfNeeded();
      for (const control of await controls(page)) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
    }
    const clipped = await page.locator('.poker :not(.poker-read)').evaluateAll((all) => {
      const tooWide = all.filter((each) => each.scrollWidth > each.clientWidth + 1);
      return tooWide.filter(({ clientWidth }) => clientWidth > 0).map((each) => each.outerHTML);
    });
    expect(clipped).toEqual([]);
  }
  await button(page, 'All in').tap();
  await button(page, /^All in: /).tap();
  await expect(tiles(page).filter({ hasText: 'Bet 2,000, All in' })).toHaveCount(1);
  await button(await onTurn(pages.filter((each) => each !== page)), 'Fold').tap();
  await expect(tiles(page).filter({ hasText: 'Folded' })).toHaveCount(1);
});

async function controls(page: Page): Promise<Locator[]> {
  const all = page.locator('.poker-actions').locator('button, input, .poker-card');
  await expect(all).toHaveCount(2 + 4 + 3 + 2);
  return all.all();
}
