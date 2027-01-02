import type { Locator, Page } from '@playwright/test';
import { createRoom, expect, test, timeToResult } from '../players';

const PHONE_WIDTHS = [320, 360];

const button = (within: Page | Locator, name: string) =>
  within.getByRole('button', { name, exact: true });
const team = (page: Page, name: 'Sun' | 'Moon') =>
  page.getByRole('region', { name: new RegExp(`${name}$`) });
const cards = (page: Page) => page.getByRole('list', { name: 'Words' }).getByRole('listitem');

interface Side {
  name: 'Sun' | 'Moon';
  spymaster: Page;
  guesser: Page;
}

/**
 * The first player makes a room and starts, the others join. The first two are Sun, the next two
 * Moon, and others only watch or join as `more` says.
 */
async function start(pages: Page[], more: 'watch' | 'Sun' = 'watch'): Promise<[Side, Side]> {
  const [host, ...guests] = pages;
  await host!.goto('./');
  await createRoom(host!, 'Word Spies');
  for (const [i, guest] of guests.entries()) {
    await guest.goto(host!.url());
    if (i > 2 && more === 'watch') await guest.getByLabel('Only watch').check();
  }
  const players = host!.getByRole('list', { name: 'Players' }).getByRole('listitem');
  await expect(players).toHaveCount(pages.length);
  const watching = more === 'watch' ? pages.length - 4 : 0;
  await expect(players.filter({ hasText: 'watching' })).toHaveCount(watching);
  await button(host!, 'Start').click();

  const [a, b, c, d, ...rest] = pages as [Page, Page, Page, Page, ...Page[]];
  await expect(a.getByText('Choose a team.')).toBeVisible();
  await expect(button(a, 'Start the match')).toHaveAttribute('aria-disabled', 'true');
  await button(team(a, 'Sun'), 'Join as spymaster').click();
  await button(team(b, 'Sun'), 'Join as guesser').click();
  await button(team(c, 'Moon'), 'Join as spymaster').click();
  await button(team(d, 'Moon'), 'Join as guesser').click();
  if (more === 'Sun') {
    for (const page of rest) {
      await button(team(page, 'Sun'), 'Join as guesser').click();
    }
  }
  await expect(b.getByText('Everyone is ready.')).toBeVisible();
  await button(a, 'Start the match').click();
  await expect(cards(b)).toHaveCount(25);

  const sun: Side = { name: 'Sun', spymaster: a, guesser: b };
  const moon: Side = { name: 'Moon', spymaster: c, guesser: d };
  await expect(a.getByText(/^(Your|Moon's) turn\./)).toBeVisible();
  const sunFirst = await a.getByText('Your turn. Give your team a clue.').isVisible();
  return sunFirst ? [sun, moon] : [moon, sun];
}

/** The words with this text behind them, as the spymaster sees it. "Sun" must not find "sunset". */
async function wordsOf({ spymaster }: Side, kind: string): Promise<string[]> {
  return cards(spymaster)
    .filter({ hasText: new RegExp(`${kind}$`) })
    .locator('.word-spies-word')
    .allInnerTexts();
}

async function giveClue({ spymaster, guesser }: Side, word: string, number: number) {
  await spymaster.getByLabel('Clue, one word').fill(word);
  await spymaster.getByLabel('How many words').selectOption(String(number));
  await button(spymaster, 'Give clue').click();
  await expect(guesser.getByText(`Your turn. The clue is “${word}”, ${number}.`)).toBeVisible();
}

async function reveal({ guesser }: Side, word: string) {
  await button(guesser, word).click();
  await button(guesser, `Reveal “${word}”`).click();
  await expect(guesser.getByText(`chose “${word}”`)).toBeVisible();
}

const effect = (page: Page) => page.locator('.word-spies-effect');

/** Only the sign of this player is filled. */
async function expectToAct(pages: Page[], player: Page) {
  for (const page of pages) {
    await expect(page.locator('.turn-sign.act')).toHaveCount(page === player ? 1 : 0);
  }
}

test('a full match of four players to a win, with a reload on the way', async ({ openPlayers }) => {
  // Many guesses, and CI can be several times slower than a laptop.
  test.setTimeout(120_000);
  const pages = await openPlayers(5);
  const [first, second] = await start(pages);
  const watcher = pages[4];

  // Only spymasters see the key, and the screens say who is what.
  await expect(cards(first.spymaster).filter({ hasText: 'assassin' })).toHaveCount(1);
  for (const page of [first.guesser, second.guesser, watcher]) {
    await expect(cards(page).filter({ hasText: /Sun|Moon|nobody|assassin/ })).toHaveCount(0);
  }
  await expect(first.spymaster.getByText(`You are the spymaster of ${first.name}.`)).toBeVisible();
  await expect(first.guesser.getByText(`You are a guesser of ${first.name}.`)).toBeVisible();
  const agents = await wordsOf(first, first.name);
  const others = await wordsOf(first, second.name);
  const nobody = await wordsOf(first, 'nobody');
  expect([agents.length, others.length, nobody.length]).toEqual([9, 8, 7]);

  // A clue with a word of the board is refused, with the reason.
  await first.spymaster.getByLabel('Clue, one word').fill(`${agents[0]!}s`);
  await button(first.spymaster, 'Give clue').click();
  await expect(first.spymaster.getByRole('alert')).toContainText('cannot contain a hidden word');
  await expectToAct(pages, first.spymaster);
  await giveClue(first, 'zzz', 2);
  await expectToAct(pages, first.guesser);
  await reveal(first, agents.pop()!);
  for (const page of pages) await expect(effect(page)).toHaveClass(/ right$/);
  await expect(first.guesser.getByText('2 guesses left')).toBeVisible();
  await reveal(first, nobody[0]!);
  for (const page of pages) await expect(effect(page)).toHaveClass(/ nobody$/);
  await expectToAct(pages, second.spymaster);

  await giveClue(second, 'zz-zz', 1);
  await expect(button(second.guesser, 'End turn')).toHaveAttribute('aria-disabled', 'true');
  await reveal(second, others[0]!);
  await second.guesser.reload();
  await expect(second.guesser.getByText('1 guess left')).toBeVisible();
  await expect(cards(second.guesser).filter({ hasText: '✓' })).toHaveCount(3);
  await expect(effect(second.guesser)).toHaveCount(0);
  await button(second.guesser, 'End turn').click();

  await giveClue(first, 'zzzz', 9);
  for (const word of agents) await reveal(first, word);
  await expect(first.guesser.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(first.spymaster.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(second.guesser.getByText(`All agents of ${first.name} are found.`)).toBeVisible();
  // Now everyone sees the key.
  await expect(cards(watcher).filter({ hasText: 'assassin' })).toHaveCount(1);
});

test('on phones, a match that ends with the assassin', async ({ openPlayers }) => {
  test.slow();
  const viewport = { width: PHONE_WIDTHS[0]!, height: 568 };
  const pages = await openPlayers(4, { viewport, hasTouch: true, isMobile: true });
  const [first, second] = await start(pages);
  const [assassin] = await wordsOf(first, 'assassin');
  await first.spymaster.getByLabel('Clue, one word').fill(assassin!);
  await button(first.spymaster, 'Give clue').tap();
  await expect(first.spymaster.getByRole('alert')).toBeInViewport();
  await giveClue(first, 'zzz', 9);
  // The form is gone, so the focus is on what happens now.
  await expect(first.spymaster.locator(':focus')).toContainText('Your team is guessing.');
  for (const page of [first.guesser, first.spymaster]) await expectToFit(page);

  await second.guesser.emulateMedia({ reducedMotion: 'reduce' });
  const toResult = await timeToResult(first.guesser);
  await reveal(first, assassin!);
  for (const page of pages) await expect(effect(page)).toHaveClass(/ deadly$/);
  const moving = await second.guesser.locator('.word-spies').evaluate(
    (game) => game.getAnimations({ subtree: true }).length,
  );
  expect(moving).toBe(0);
  await expect(second.guesser.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(first.guesser.getByText(`${first.name} found the assassin.`)).toBeVisible();
  expect(await toResult()).toBeGreaterThan(900);

  // No effect makes the page wider, also not half way in the last column.
  for (const outcome of ['right', 'wrong', 'nobody', 'deadly']) {
    const playing = await effect(first.guesser).evaluate((span, name) => {
      const card = span.parentElement!;
      card.style.gridColumn = '3';
      span.setAttribute('class', '');
      void card.offsetWidth;
      span.setAttribute('class', `word-spies-effect ${name}`);
      const all = card.getAnimations({ subtree: true });
      for (const animation of all) {
        animation.pause();
        animation.currentTime = 650;
      }
      return all.length;
    }, outcome);
    expect(playing).toBeGreaterThan(0);
    await expectToFit(first.guesser);
  }
  await expect(cards(first.guesser).filter({ hasText: '✓ assassin' })).toHaveCount(1);
  await expectToFit(first.guesser);
});

test('a teammate takes over when the spymaster leaves', async ({ openPlayers }) => {
  const pages = await openPlayers(5);
  await start(pages, 'Sun');
  const [spymaster, guesser, , , extra] = pages;
  await button(spymaster, 'Leave room').click();
  await expect(button(extra, 'Become the spymaster')).toBeVisible();
  await button(extra, 'Become the spymaster').focus();
  await button(guesser, 'Become the spymaster').click();
  // The button is gone, so the focus is on what happens now.
  await expect(extra.locator(':focus')).toContainText('Time left');
  await expect(guesser.getByText('You are the spymaster of Sun.')).toBeVisible();
  await expect(cards(guesser).filter({ hasText: 'assassin' })).toHaveCount(1);
  await expect(button(extra, 'Become the spymaster')).toHaveCount(0);
  await expect(cards(extra).filter({ hasText: 'assassin' })).toHaveCount(0);
});

/** On small phones, nothing sticks out at the side, and every word is on one line and inside its card. */
async function expectToFit(page: Page) {
  for (const width of PHONE_WIDTHS) {
    await page.setViewportSize({ width, height: 568 });
    await expectToFitIn(page, width);
  }
}

async function expectToFitIn(page: Page, width: number) {
  expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(width);
  const words = page.locator('.word-spies-word');
  await expect(words).toHaveCount(25);
  const tooBig = await words.evaluateAll((all) => {
    const fits = (word: Element) => {
      const { height, width } = word.getBoundingClientRect();
      const size = parseFloat(getComputedStyle(word).fontSize);
      return size >= 13 && height < size * 2 && width <= word.parentElement!.clientWidth;
    };
    // The widest words of the list, which are not on every board.
    const text = all[0]!.firstChild!;
    const own = text.nodeValue;
    const wide = ['mushroom', 'mountain', 'sandwich', 'hammock'].filter((word) => {
      text.nodeValue = word;
      return !fits(all[0]!);
    });
    text.nodeValue = own;
    return [...wide, ...all.filter((word) => !fits(word)).map((word) => word.textContent)];
  });
  expect(tooBig).toEqual([]);
}
