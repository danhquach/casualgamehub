import type { Locator, Page } from '@playwright/test';
import { createRoom, expect, test, timeToResult } from '../players';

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
  await createRoom(host!, 'Poker');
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

/** Goes all in, which has to be confirmed. */
async function allIn(page: Page) {
  // Who has too few chips to raise can only call.
  if (await amount(page).isEnabled()) {
    await button(page, 'All in').click();
    await button(page, /^All in: /).click();
  } else await button(page, /^Call /).click();
  // Nor is it asked when it takes only some of the chips.
  const yes = button(page, 'Yes, go all in');
  if (await yes.isVisible()) await yes.click();
  await expect(page.getByText('Your turn.')).toHaveCount(0);
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
const boxesOf = async (all: Locator) =>
  Promise.all((await all.all()).map(async (each) => (await each.boundingBox())!));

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
  for (const page of pages) {
    const acting = page === slow ? 1 : 0;
    await expect(page.locator('.turn-sign.act')).toHaveCount(acting);
    await expect(page.locator('.poker-actions.turn')).toHaveCount(acting);
  }
  await expect(tiles(slow).filter({ hasText: 'Folded' })).toHaveCount(1, { timeout: 25_000 });
  await button(await onTurn(pages.filter((page) => page !== slow)), 'Fold').click();
  // The half of the big blind that nobody called goes back.
  await expect(slow.getByText(/ won 20\. Everyone else folded\.$/)).toBeVisible();
  await expect(slow.locator('.poker-seat.won')).toContainText('Won 20');

  // Now all three have a different number of chips.
  await expect(slow.getByText('Hand 2.')).toBeVisible({ timeout: 10_000 });
  const first = await onTurn(pages);
  // Someone else reloads, so the time of the turn goes on.
  const other = pages.find((page) => page !== first)!;
  const before = await namesOf(myCards(other));
  await other.reload();
  await expect(myCards(other)).toHaveCount(2);
  expect(await namesOf(myCards(other))).toEqual(before);
  // Nothing is dealt again.
  await expect(other.locator('.dealt')).toHaveCount(0);

  // Whoever wins both pots wins the match at once.
  const toResult = await timeToResult(pages[0]);
  await allIn(first);
  for (let i = 0; i < 2; i++) await allIn(await onTurn(pages.filter((page) => page !== first)));
  for (const page of pages) {
    const pots = page.locator('.poker-pots > li');
    await expect(pots).toHaveText([
      /^Main pot: 5,970, won by .+ with /,
      /^Side pot: 20, won by .+ with /,
    ]);
    await expect(board(page)).toHaveCount(5);
    // Everyone was all in, so everyone shows.
    await expect(page.getByRole('img', { name: 'Two hidden cards' })).toHaveCount(0);
  }

  // The last one at the table wins.
  await button(pages[1], 'Leave room').click();
  await button(pages[2], 'Leave room').click();
  await expect(pages[0].getByRole('heading', { name: /won[.!]$/ })).toBeVisible();
  // The last chips are seen before the result covers them.
  expect(await toResult()).toBeGreaterThan(1900);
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
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const each of pages) {
    await each.evaluate(() => {
      const chips: string[] = [];
      Object.assign(window, { chips });
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes) chips.push(...Array.from(addedNodes, () => 'chips'));
      }).observe(document.querySelector('.poker-sky')!, { childList: true });
    });
  }
  const moved = (each: Page) =>
    each.evaluate(() => (window as unknown as { chips: string[] }).chips.length);
  await button(other, 'Call 30').click();
  await expect(board(other)).toHaveCount(3);
  await expect(other.locator('.poker-table .dealt')).toHaveCount(3);
  // The bets of both go to the pot, and only without movement they are there at once.
  await expect.poll(() => moved(other)).toBe(2);
  await expect(board(page)).toHaveCount(3);
  expect(await moved(page)).toBe(0);
  const moving = await page
    .locator('.poker')
    .evaluate((game) => game.getAnimations({ subtree: true }).length);
  expect(moving).toBe(0);
  await expect(other.getByText('Pot: 100')).toBeVisible();

  // The next card comes alone, and at the end the pot goes to who won.
  const first = await onTurn(pages);
  await button(first, 'Check').click();
  await button(await onTurn(pages.filter((each) => each !== first)), 'Check').click();
  await expect(board(other)).toHaveCount(4);
  const order = await other
    .locator('.poker-table .dealt')
    .last()
    .evaluate((card: HTMLElement) => card.style.getPropertyValue('--order'));
  expect(Number(order)).toBe(0);
  expect(await moved(other)).toBe(2);
  const last = await onTurn(pages);
  await button(last, 'Fold').click();
  await button(last, 'Yes, fold').click();
  await expect(other.locator('.poker-seat.won')).toContainText('Won 100');
  await expect.poll(() => moved(other)).toBe(3);
  expect(await moved(page)).toBe(0);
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
  // And these are the widest cards.
  const mine = page.getByRole('list', { name: 'Your cards' }).getByRole('img');
  await mine.evaluateAll((all) => all.forEach((card) => (card.textContent = '10♦')));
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
  await button(page, 'Yes, go all in').tap();
  await expect(tiles(page).filter({ hasText: 'Bet 2,000, All in' })).toHaveCount(1);
  await button(await onTurn(pages.filter((each) => each !== page)), 'Fold').tap();
  await expect(tiles(page).filter({ hasText: 'Folded' })).toHaveCount(1);
});

async function controls(page: Page): Promise<Locator[]> {
  const all = page.locator('.poker-actions').locator('button, input, .poker-card');
  await expect(all).toHaveCount(2 + 4 + 3 + 2);
  return all.all();
}

test('a showdown says who won with what, and who does not show', async ({ openPlayers }) => {
  test.setTimeout(150_000);
  const pages = await openPlayers(4);
  await start(pages);
  const [page] = pages;
  const beaten = page.getByText(/^Beaten, cards not shown/);
  // Nobody bets. Only when every hand is better than the one before, all are shown.
  for (let hand = 1; ; hand++) {
    await expect(page.getByText(`Hand ${hand}.`)).toBeVisible({ timeout: 15_000 });
    const over = page.getByText('Next hand in');
    while (!(await over.isVisible())) {
      const next = await onTurnOrOver(pages, over);
      if (!next) break;
      await button(next, /^(Check|Call [\d,]+)$/).click();
      await expect(next.getByText('Your turn.')).toHaveCount(0);
    }
    if ((await beaten.count()) > 0) break;
    expect(hand).toBeLessThan(8);
  }
  await expect(page.getByText(/ (won|shared) 80 with .+\.$/i).first()).toBeVisible();
  for (const each of pages) {
    for (const tile of await tiles(each).all()) {
      const shown = (await tile.getByRole('list', { name: /^Cards of / }).count()) === 1;
      const hidden = (await tile.getByText(/^Beaten, cards not shown/).count()) === 1;
      // The own beaten hand can be seen, but only by its player.
      if (await tile.getByText(/\(you\)/).isVisible()) expect(shown).toBe(true);
      else expect(shown).toBe(!hidden);
      if (shown) await expect(tile).toContainText(HAND);
      else await expect(tile).not.toContainText(HAND);
    }
    // Five cards, unless the pot is shared.
    const marked = each.getByRole('img', { name: /, in the winning hand$/ });
    expect(await marked.count()).toBeGreaterThanOrEqual(5);
    await expect(each.locator('.poker-card.best')).toHaveCount(await marked.count());
  }
});

const HAND = /High card|Pair|Two pair|Three of a kind|Straight|Flush|Full house|Four of a kind/;

/** The page whose turn it is, or null when the hand ends first. */
async function onTurnOrOver(pages: Page[], over: Locator): Promise<Page | null> {
  let found: Page | null = null;
  await expect(async () => {
    found = null;
    for (const page of pages) if (await page.getByText('Your turn.').isVisible()) found = page;
    expect(found !== null || (await over.isVisible())).toBe(true);
  }).toPass();
  return found;
}

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const) {
  test(`the result covers no cards at ${width} by ${height}`, async ({ openPlayers }) => {
    test.setTimeout(90_000);
    const pages = await openPlayers(2, { viewport: { width, height } });
    await start(pages);
    const result = pages[0].locator('.ending-card');
    let first!: Page;
    // Until the hands are not the same.
    for (let hand = 1; hand < 6; hand++) {
      await expect(pages[0].getByText(`Hand ${hand}.`)).toBeVisible({ timeout: 15_000 });
      first = await onTurn(pages);
      await allIn(first);
      await first.locator('.poker summary').focus();
      await allIn(pages.find((page) => page !== first)!);
      await expect(pages[0].getByText(/ (won|shared) /).first()).toBeVisible();
      if (!(await pages[0].getByText(/ shared /).isVisible())) break;
    }
    // Who was on the board gets to what is next, which comes before the board.
    await expect(first.getByRole('group', { name: 'What is next' })).toBeFocused({
      timeout: 10_000,
    });
    for (const page of pages) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator('.ending ~ .board')).toHaveCount(1);
      const ending = page.locator('.ending-card');
      await expect(ending).toBeVisible({ timeout: 10_000 });
      await expect(ending).toContainText(/ won 4,000 with (a |two |three |four )/i);
      const [card] = await boxesOf(ending);
      const cards = await boxesOf(page.locator('.poker-card'));
      // Five on the table, and two of each player.
      expect(cards).toHaveLength(9);
      for (const box of cards) expect(overlaps(box, card!)).toBe(false);
      for (const each of await page.locator('.poker-table .poker-card').all()) {
        await expect(each).toBeInViewport({ ratio: 1 });
      }
    }
    // Nothing is too wide on a small phone, also with four tens.
    await pages[0].setViewportSize({ width: 320, height: 568 });
    const sizes = await pages[0].locator('html').evaluate((html) => {
      document.body.style.fontFamily = 'Verdana, "DejaVu Sans"';
      for (const card of html.querySelectorAll('.poker-card [role=img]')) card.textContent = '10♦';
      const table = html.querySelector('.poker-table')!;
      return [html.scrollWidth - 320, table.scrollWidth - table.clientWidth];
    });
    for (const size of sizes) expect(size).toBeLessThanOrEqual(0);
    await button(pages[0], 'Close').press('Enter');
    await expect(result).toHaveCount(0);
    await expect(pages[0].getByRole('heading', { name: /won[.!]$/ })).toBeFocused();
  });
}

test('the buttons are large, apart, and stay where they are', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  await start(pages);
  const buttons = (page: Page) => page.locator('.poker-actions button');
  const first = await onTurn(pages);
  const second = pages.find((page) => page !== first)!;
  const places = [];
  for (const width of [1280, 390, 320]) {
    for (const page of pages) {
      await page.setViewportSize({ width, height: 800 });
      const boxes = await boxesOf(buttons(page));
      expect(boxes).toHaveLength(4 + 1 + 2);
      for (const [i, box] of boxes.entries()) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        // With 8 more pixels around it, or nearly, as there are fractions.
        const { x, y, width, height } = box;
        const around = { x: x - 7.9, y: y - 7.9, width: width + 15.8, height: height + 15.8 };
        for (const other of boxes.slice(i + 1)) expect(overlaps(around, other)).toBe(false);
      }
    }
  }
  for (const page of pages) places.push(await boxesOf(buttons(page)));

  // Taps at the moment the turn begins were meant for something else.
  const tapped = second.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector('.poker-actions.turn')) return;
          observer.disconnect();
          const all = document.querySelectorAll<HTMLElement>('.poker-moves button');
          for (const each of all) each.click();
          resolve(all.length);
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      }),
  );
  await button(first, 'Call 10').click();
  expect(await tapped).toBe(2);
  await expect(button(second, 'Check')).toHaveAttribute('aria-disabled', 'false');
  await expect(second.getByText('Your turn. You can check.')).toBeVisible();
  await expect(second.getByRole('alertdialog')).toHaveCount(0);

  for (const [i, page] of pages.entries()) {
    expect(await boxesOf(buttons(page))).toEqual(places[i]);
  }
});

test('a fold that is free has to be confirmed, also by keyboard', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  await start(pages);
  const first = await onTurn(pages);
  await button(first, 'Call 10').click();
  const page = await onTurn(pages.filter((each) => each !== first));
  const fold = button(page, 'Fold');
  const question = page.getByRole('alertdialog', { name: 'You can check for free. Fold anyway?' });
  const secondsLeft = async () => {
    const text = await page.locator('.poker-time').textContent();
    const [, minutes, seconds] = text!.match(/(\d+):(\d+)/)!;
    return Number(minutes) * 60 + Number(seconds);
  };
  await expect(fold).toHaveAttribute('aria-disabled', 'false');
  const before = await secondsLeft();
  await fold.press('Enter');
  await expect(question).toBeFocused();
  // A key that is pressed twice does nothing.
  await page.keyboard.press('Enter');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(fold).toBeFocused();

  await page.keyboard.press('Enter');
  await button(page, 'Go back').press('Enter');
  await expect(fold).toBeFocused();
  await page.waitForTimeout(1100);
  await page.keyboard.press('Enter');
  await expect(question).toBeFocused();
  // The time goes on.
  expect(await secondsLeft()).toBeLessThan(before);
  const yes = button(page, 'Yes, fold');
  await expect(yes).toHaveAttribute('aria-disabled', 'false');
  await yes.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(first.getByText('You won 40. Everyone else folded.')).toBeVisible();
  // Nobody sees what either of them had.
  await expect(first.getByRole('list', { name: /^Cards of / })).toHaveCount(1);
});
