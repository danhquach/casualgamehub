import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');

/** Right after a deploy, GitHub may still send the previous page for a moment. */
async function openHub(page: Page, address: string) {
  await expect(async () => {
    await page.goto(address);
    await page.reload();
    await expect(page.getByRole('status')).toHaveText('Server: online', { timeout: 20_000 });
  }).toPass({ timeout: 180_000 });
}

test('two players meet in a room', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await openHub(alice, './');
  await alice.getByRole('button', { name: 'Create a room' }).click();
  await expect(players(alice)).toHaveCount(1);

  await openHub(bob, alice.url());
  await expect(players(alice)).toHaveCount(2);
  await bob.reload();
  await expect(players(bob)).toHaveCount(2);

  for (const page of [bob, alice]) {
    await page.getByRole('button', { name: 'Leave room' }).click();
    await expect(page.getByRole('button', { name: 'Create a room' })).toBeVisible();
  }
});
