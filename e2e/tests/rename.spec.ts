import type { Page } from '@playwright/test';
import { expect, test } from '../players';

async function rename(page: Page, name: string) {
  await page.getByRole('button', { name: 'Change name' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
}

const names = (page: Page) =>
  page.getByRole('list', { name: 'Players' }).getByRole('listitem').locator('strong');
const myName = (page: Page) => page.getByText(/^You are /).locator('strong');

test('everyone in the room sees a new name, and it survives a reload', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await rename(alice, '  Sam ');
  await expect(myName(alice)).toHaveText('Sam');

  await alice.getByRole('button', { name: 'Create a room' }).click();
  await expect(names(alice)).toHaveText(['Sam']);
  await bob.goto(alice.url());
  await expect(names(bob)).toHaveCount(2);
  await rename(bob, 'sam');
  for (const page of [alice, bob]) await expect(names(page)).toHaveText(['Sam', 'sam 2']);
  await expect(myName(bob)).toHaveText('sam 2');

  await rename(alice, 'Alex');
  for (const page of [alice, bob]) await expect(names(page)).toHaveText(['Alex', 'sam 2']);
  await alice.reload();
  await expect(myName(alice)).toHaveText('Alex');
});

test('HTML in a name is shown as text', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await alice.getByRole('button', { name: 'Create a room' }).click();
  await expect(names(alice)).toHaveCount(1);
  await bob.goto(alice.url());

  const html = '<img src=x>';
  await rename(alice, html);
  for (const page of [alice, bob]) {
    await expect(names(page).first()).toHaveText(html);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expect(page).toHaveTitle('Casual Game Hub');
  }
});

test('a name that is too short is refused, and cancel keeps the old one', async ({
  openPlayers,
}) => {
  const [page] = await openPlayers(1);
  await page.goto('./');
  const before = await myName(page).innerText();
  await rename(page, ' J ');
  await expect(page.getByRole('alert')).toHaveText('A name has 2 to 20 characters.');

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(myName(page)).toHaveText(before);
});
