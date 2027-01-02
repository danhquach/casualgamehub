import type { Page } from '@playwright/test';
import { createRoom, expect, pressTab, test } from '../players';

const PHONE = { width: 360, height: 640 };
const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');

/** Goes to the control with Tab, as someone without a mouse does. */
async function tabTo(page: Page, name: string) {
  const control = page
    .getByLabel(name, { exact: true })
    .or(page.getByRole('combobox', { name, exact: true }))
    .or(page.getByRole('button', { name }))
    .or(page.getByRole('link', { name }));
  const isThere = () =>
    control.evaluateAll((all) => all.some((element) => element === document.activeElement));
  for (let i = 0; i < 20; i++) {
    if (await isThere()) return;
    await pressTab(page);
  }
  throw new Error(`"${name}" cannot be reached with Tab`);
}

/** From the home page to a new room. */
async function pressCreate(page: Page, game: string) {
  await tabTo(page, game);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: game })).toBeFocused();
  await press(page, 'Create a room');
}

async function press(page: Page, name: string) {
  await expect(page.getByRole('button', { name })).toBeEnabled();
  await tabTo(page, name);
  await page.keyboard.press('Enter');
}

/** Nothing sticks out at the side, and every control is big enough to tap. */
async function expectToFit(page: Page) {
  const root = page.locator('html');
  expect(await root.evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  // All at once, because open rooms of other tests come and go.
  const boxes = await page.locator('button, input').evaluateAll((all) =>
    all.map((control) => {
      const { left, right, height } = control.getBoundingClientRect();
      return { left, right, height };
    }),
  );
  for (const { left, right, height } of boxes) {
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(PHONE.width);
    expect(height).toBeGreaterThanOrEqual(44);
  }
}

test('two players join by the copied link, one renames, the other sees it', async ({
  openPlayers,
  browserName,
}) => {
  const [host, alice, bob] = await openPlayers(3);
  // Only there can a test read the clipboard.
  const canRead = browserName === 'chromium';
  if (canRead) await host.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await host.goto('./');
  await createRoom(host);
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByText('Link copied.')).toBeVisible();
  const link = host.url();
  if (canRead) expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await alice.goto(link);
  await expect(players(host)).toHaveCount(2);
  await bob.goto(link);
  await expect(players(alice)).toHaveCount(3);
  await alice.getByRole('button', { name: 'Change name' }).click();
  await alice.getByLabel('Your name').fill('Alex');
  await alice.getByRole('button', { name: 'Save' }).click();
  await expect(players(bob).nth(1)).toContainText('Alex');
});

test('without access to the clipboard, the link is selected to copy by hand', async ({
  openPlayers,
}) => {
  const [page] = await openPlayers(1);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  );
  await page.goto('./');
  await createRoom(page);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Copy the selected link yourself.')).toBeVisible();
  const field = page.getByLabel('Link to this room');
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(page.url());
});

test('everything works with only a keyboard', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await expect(alice.getByRole('status')).toHaveText('Server: online');
  await pressTab(alice);
  await expect(alice.getByRole('button', { name: 'Sound' })).toBeFocused();
  await pressTab(alice);
  await expect(alice.getByRole('button', { name: 'Change name' })).toBeFocused();
  await alice.keyboard.press('Enter');
  await expect(alice.getByLabel('Your name')).toBeFocused();
  await alice.keyboard.press('ControlOrMeta+a');
  await alice.keyboard.type('Alice');
  await alice.keyboard.press('Enter');
  await expect(alice.getByRole('button', { name: 'Change name' })).toBeFocused();

  await pressCreate(alice, 'Word Spies');
  const title = alice.getByRole('heading', { name: /^Room/ });
  await expect(title).toBeFocused();
  const code = (await title.innerText()).replace('Room ', '');

  await bob.goto('./');
  await tabTo(bob, 'Room code');
  await bob.keyboard.type(code);
  await bob.keyboard.press('Enter');
  await expect(players(alice)).toHaveCount(2);

  await tabTo(bob, 'Leave room');
  alice.once('dialog', (dialog) => void dialog.accept());
  await tabTo(alice, 'Copy link');
  await pressTab(alice);
  await expect(alice.getByRole('button', { name: 'Set a password' })).toBeFocused();
  await pressTab(alice);
  await expect(alice.getByRole('button', { name: /^Remove/ })).toBeFocused();
  await alice.keyboard.press('Enter');
  await expect(players(alice)).toHaveCount(1);
  await expect(alice.getByRole('list', { name: 'Players' })).toBeFocused();
  await expect(bob.getByRole('heading', { name: 'You are not in a room' })).toBeFocused();
  await press(bob, 'Back to home');
  await expect(bob.getByRole('heading', { name: 'Choose a game' })).toBeFocused();

  await press(alice, 'Leave room');
  await expect(alice.getByRole('button', { name: 'Create a room' })).toBeVisible();
});

test('the host runs matches with only a keyboard', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await expect(alice.getByRole('status')).toHaveText('Server: online');
  await pressCreate(alice, 'Poker');
  await expect(alice.getByRole('heading', { name: /^Room/ })).toBeFocused();
  await bob.goto(alice.url());
  await expect(players(alice)).toHaveCount(2);

  await tabTo(alice, 'Game');
  await alice.keyboard.type('Sea');
  await expect(bob.getByText('Sea Battle')).toBeVisible();
  await press(alice, 'Start');
  await expect(alice.getByRole('heading', { name: 'Sea Battle' })).toBeFocused();
  await press(alice, 'Ready');
  await bob.getByRole('button', { name: 'Leave room' }).click();
  const result = alice.getByRole('heading', { name: 'You won!' });
  await expect(result).toBeVisible();

  await bob.goto(alice.url());
  await expect(players(alice)).toHaveCount(2);
  await press(alice, 'Rematch');
  await expect(alice.getByRole('heading', { name: 'Sea Battle' })).toBeFocused();
  await bob.getByRole('button', { name: 'Leave room' }).click();
  await expect(result).toBeVisible();
  await press(alice, 'Change game');
  await expect(alice.getByRole('heading', { name: 'Next game' })).toBeFocused();
});

test('every screen fits a small phone, also with the longest names', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  for (const page of [alice, bob]) {
    await page.setViewportSize(PHONE);
    await page.goto('./');
    await expectToFit(page);
    await page.getByRole('button', { name: 'Change name' }).click();
    await page.getByLabel('Your name').fill('W'.repeat(20));
    await expectToFit(page);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('W'.repeat(20))).toBeVisible();
    await expectToFit(page);
  }
  await createRoom(alice, 'Poker');
  await expect(players(alice)).toHaveCount(1);
  await bob.getByRole('link', { name: 'Poker' }).click();
  // Other tests can have rooms there too.
  const code = alice.url().slice(-6);
  await expect(bob.getByRole('button', { name: new RegExp(`^Join .*${code}`) })).toBeVisible();
  await expectToFit(bob);
  await bob.goto(alice.url());
  await expect(players(alice)).toHaveCount(2);
  for (const page of [alice, bob]) await expectToFit(page);

  await bob.goto('./#/r/BCDFGH');
  await expect(bob.getByRole('alert')).toBeVisible();
  await expectToFit(bob);
});
