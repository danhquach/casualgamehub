import type { Page } from '@playwright/test';
import { controlNetwork, RECONNECT } from '../network';
import { createRoom, expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');

test('a player who loses the connection in a room gets their place back', async ({
  openPlayers,
}) => {
  const [alice, bob] = await openPlayers(2);
  const network = await controlNetwork(alice);
  await alice.goto('./');
  await createRoom(alice);
  await expect(players(alice)).toHaveCount(1);
  await bob.goto(alice.url());
  await expect(players(alice)).toHaveCount(2);
  const before = await players(bob).allInnerTexts();

  // Text being typed survives, too.
  await alice.getByRole('button', { name: 'Change name' }).click();
  await alice.getByLabel('Your name').fill('Alice');
  network.disconnect();
  await expect(alice.getByRole('status')).toHaveText('Connection lost. Reconnecting…');
  await expect(players(alice)).toHaveCount(2);
  // The sound works without the server.
  const buttons = await alice.getByRole('button').and(alice.locator(':not(.sound)')).all();
  for (const button of buttons) await expect(button).toBeDisabled();
  await expect(players(bob).first()).toContainText('offline');

  network.restore();
  await expect(alice.getByRole('status')).toHaveText('Server: online', RECONNECT);
  await expect(players(bob)).toHaveText(before);
  await alice.getByRole('button', { name: 'Save' }).click();
  await expect(players(bob).first()).toHaveText(/Alice/);
});

test('reloading keeps the place, and leaving while offline gives it up', async ({
  openPlayers,
}) => {
  const [alice, bob] = await openPlayers(2);
  const network = await controlNetwork(alice);
  await alice.goto('./');
  await createRoom(alice);
  await expect(players(alice)).toHaveCount(1);
  await bob.goto(alice.url());
  await expect(players(bob)).toHaveCount(2);
  const before = await players(bob).allInnerTexts();

  await alice.reload();
  await expect(players(alice)).toHaveCount(2);
  await expect(players(bob)).toHaveText(before);

  network.disconnect();
  await expect(players(bob).first()).toContainText('offline');
  await alice.goBack();
  network.restore();
  await expect(players(bob)).toHaveCount(1, RECONNECT);
});
