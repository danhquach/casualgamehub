import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const PASSWORD = 'Open <b>sesame</b>';
const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function enter(page: Page, password: string) {
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Join').click();
}

test('only who knows the password gets into the room', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  for (const page of [alice, bob]) {
    await page.goto('./');
    await page.getByRole('link', { name: 'Poker' }).click();
  }
  await alice.getByLabel('Password (optional)').fill(PASSWORD);
  await button(alice, 'Create a room').click();
  await expect(alice.getByText('New players need the password.')).toBeVisible();

  // From the list.
  const code = alice.url().slice(-6);
  const room = bob.getByRole('list', { name: 'Open rooms' }).getByRole('listitem');
  await room.filter({ hasText: code }).getByRole('button', { name: /password needed$/ }).click();
  await expect(bob.getByRole('heading', { name: 'This room has a password' })).toBeFocused();
  await enter(bob, 'wrong');
  await expect(bob.getByRole('alert')).toHaveText('That is not the password.');
  await expect(bob.getByLabel('Password', { exact: true })).toHaveValue('wrong');
  await expect(players(alice)).toHaveCount(1);
  await enter(bob, PASSWORD);
  await expect(players(alice)).toHaveCount(2);

  // With a place in the room, it is not needed again.
  await bob.reload();
  await expect(players(bob)).toHaveCount(2);
  expect(await bob.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('sesame');

  // The link is not enough, until the host opens the room for everyone.
  await carol.goto(alice.url());
  await expect(carol.getByRole('heading', { name: 'This room has a password' })).toBeVisible();
  await button(alice, 'Remove password').click();
  await expect(alice.getByText('Everyone can join this room.')).toBeVisible();
  await expect(button(alice, 'Set a password')).toBeFocused();
  await carol.reload();
  await expect(players(carol)).toHaveCount(3);
  await expect(button(carol, 'Set a password')).toHaveCount(0);

  // And locks it again.
  await button(alice, 'Set a password').click();
  await alice.getByLabel('New password').fill('another');
  await button(alice, 'Save').click();
  await expect(carol.getByText('New players need the password.')).toBeVisible();
  await expect(button(alice, 'Change password')).toBeFocused();
  await button(carol, 'Leave room').click();
  await expect(carol.getByRole('heading', { name: 'Open rooms' })).toBeVisible();
  await carol.goto(alice.url());
  await enter(carol, PASSWORD);
  await expect(carol.getByRole('alert')).toBeVisible();
  await enter(carol, 'another');
  await expect(players(carol)).toHaveCount(3);

  // The focus does not get lost, also after an earlier change.
  await button(alice, 'Remove password').click();
  await expect(button(alice, 'Set a password')).toBeFocused();
  await button(alice, 'Set a password').click();
  await alice.getByLabel('New password').fill(' \u{200b} ');
  await button(alice, 'Save').click();
  await expect(alice.getByLabel('New password')).toBeVisible();
  await button(alice, 'Cancel').click();
  await expect(alice.getByText('Everyone can join this room.')).toBeVisible();
});
