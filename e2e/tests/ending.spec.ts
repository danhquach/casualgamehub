import type { Page } from '@playwright/test';
import { createRoom, expect, test } from '../players';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });

/**
 * On CI, WebKit has no GPU and no sound device, and can stand still for seconds when the result
 * appears with a tune.
 */
const SHOWN = { timeout: 15_000 };
test.describe.configure({ timeout: 90_000 });

/** Poker, where the last of two hosts to stay wins at once. */
async function play(pages: Page[]) {
  const [alice, bob, carol] = pages as [Page, Page, Page];
  await alice.goto('./');
  await createRoom(alice, 'Poker');
  for (const page of [bob, carol]) await page.goto(alice.url());
  await carol.getByLabel('Only watch').check();
  await expect(
    alice.getByRole('listitem').filter({ hasText: 'watching' }),
  ).toHaveCount(1);
  await button(alice, 'Start').click();
  // What is below the game moves down when it appears, and a click would miss it.
  for (const page of pages) await expect(page.getByRole('region', { name: 'Table' })).toBeVisible();
}

test('the result covers the board, can be closed, and does not come back', async ({
  openPlayers,
}) => {
  const [alice, bob, carol] = await openPlayers(3);
  await play([alice, bob, carol]);
  const board = alice.locator('.board');
  await expect(board).not.toHaveAttribute('inert');
  await button(bob, 'Leave room').click();
  await expect(heading(alice, 'You won!')).toBeVisible();
  await expect(alice.locator('.confetti')).toBeAttached(SHOWN);
  await expect(board).toHaveAttribute('inert');
  await expect(heading(carol, /^(?!You).* won\.$/)).toBeVisible();
  await expect(carol.locator('.confetti')).toHaveCount(0);
  await expect(button(alice, 'Rematch')).toHaveCount(1);

  await button(alice, 'See the board').press('Enter');
  await expect(heading(alice, 'You won!')).toBeFocused();
  await expect(board).not.toHaveAttribute('inert');
  await expect(button(alice, 'Rematch')).toHaveCount(1);

  await carol.reload();
  await expect(heading(carol, / won\.$/)).toBeVisible();
  await expect(button(carol, 'See the board')).toHaveCount(0);
});

test('someone who lost sees and hears that, and someone without sound only sees it', async ({
  openPlayers,
}) => {
  const [alice, bob, carol] = await openPlayers(3);
  for (const page of [bob, carol]) {
    await page.addInitScript(() => {
      const waves: string[] = [];
      Object.assign(window, { waves });
      // A computer without a sound device never gets there.
      AudioContext.prototype.resume = () => Promise.resolve();
      window.OscillatorNode = class extends OscillatorNode {
        constructor(context: BaseAudioContext, options?: OscillatorOptions) {
          super(context, options);
          waves.push(options!.type!);
        }
      };
    });
  }
  // As nobody can lose at once, the one who left wins here.
  await bob.routeWebSocket(/socket/, (page) => {
    const server = page.connectToServer();
    server.onMessage((message) =>
      page.send(String(message).replace(/"winners":\["seat-\d"\]/, '"winners":["seat-1"]')),
    );
  });
  await play([alice, bob, carol]);
  await button(carol, 'Sound').click();
  // Browsers play no sound before that.
  await heading(bob, 'Poker').click();
  await button(alice, 'Leave room').click();
  await expect(heading(bob, /^You lost\. .* won\.$/)).toBeVisible();
  await expect(bob.locator('.ending.lost')).toBeVisible(SHOWN);
  await expect(carol.locator('.ending')).toBeVisible(SHOWN);
  const heard = (page: Page) =>
    page.evaluate(() => (window as unknown as { waves: string[] }).waves);
  await expect.poll(async () => new Set(await heard(bob))).toEqual(new Set(['sawtooth']));
  expect(await heard(carol)).toEqual([]);
});

test('someone who was on the board gets to what is next', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  await play([alice, bob, carol]);
  await alice.locator('.board summary, .board button').first().focus();
  await button(bob, 'Leave room').click();
  // Some browsers take the focus from the board earlier, and then the heading gets it.
  const next = alice.getByRole('group', { name: 'What is next' });
  await expect(next.or(heading(alice, 'You won!')).and(alice.locator(':focus'))).toHaveCount(1, SHOWN);
});

test('with reduced motion, nothing moves', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  await alice.emulateMedia({ reducedMotion: 'reduce' });
  await play([alice, bob, carol]);
  await button(bob, 'Leave room').click();
  await expect(button(alice, 'See the board')).toBeVisible(SHOWN);
  const moving = () =>
    alice
      .locator('.ending')
      .evaluate(
        (ending) =>
          ending.getAnimations({ subtree: true }).filter(({ playState }) => playState !== 'finished')
            .length,
      );
  // It only waits a moment, so nobody presses a button by accident.
  await expect.poll(moving, { timeout: 2_500 }).toBe(0);
});

test('the sound switch is remembered', async ({ openPlayers }) => {
  const [alice] = await openPlayers(1);
  await alice.goto('./');
  const sound = button(alice, 'Sound');
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await alice.reload();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
});
