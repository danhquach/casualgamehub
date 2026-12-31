import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');

test('the host removes a player, and leaving hands the room over', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  await alice.goto('./');
  await alice.getByRole('button', { name: 'Create a room' }).click();
  await expect(players(alice)).toContainText(['host']);
  await bob.goto(alice.url());
  await expect(players(alice)).toHaveCount(2);
  await carol.goto(alice.url());
  await expect(players(alice)).toHaveCount(3);
  await expect(carol.getByRole('button', { name: /^Remove/ })).toHaveCount(0);

  // Changing your mind keeps the player.
  alice.once('dialog', (dialog) => void dialog.dismiss());
  await alice.getByRole('button', { name: /^Remove/ }).first().click();
  await expect(players(alice)).toHaveCount(3);

  alice.once('dialog', (dialog) => void dialog.accept());
  await alice.getByRole('button', { name: /^Remove/ }).first().click();
  await expect(bob.getByRole('alert')).toHaveText('The host removed you from this room.');
  await expect(players(carol)).toHaveCount(2);
  await bob.reload();
  await expect(bob.getByRole('alert')).toHaveText('The host removed you from this room.');

  await alice.getByRole('button', { name: 'Leave room' }).click();
  await expect(players(carol)).toHaveCount(1);
  await expect(players(carol)).toContainText('host');
});
