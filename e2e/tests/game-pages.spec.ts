import type { Page } from '@playwright/test';
import { createRoom, expect, test } from '../players';

const openRooms = (page: Page) => page.getByRole('list', { name: 'Open rooms' }).getByRole('listitem');
const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');
const codeOf = (page: Page) => page.url().slice(-6);

test('a player finds the room of another in the list of the game', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  for (const page of [alice, bob, carol]) await page.goto('./');
  await bob.getByRole('link', { name: 'Match-3 Battle' }).click();
  await expect(bob.getByText('For 2 players.')).toBeVisible();

  await alice.getByRole('button', { name: 'Change name' }).click();
  await alice.getByLabel('Your name').fill('<b>Alice</b>');
  await alice.getByRole('button', { name: 'Save' }).click();
  await createRoom(alice, 'Match-3 Battle');
  await expect(alice.getByRole('heading', { name: 'Next game' })).toBeVisible();
  const room = openRooms(bob).filter({ hasText: codeOf(alice) });
  await expect(room).toContainText('<b>Alice</b>');
  await expect(room).toContainText('1 player');
  await expect(room).toContainText('waiting');

  await room.getByRole('button', { name: /^Join/ }).click();
  await expect(players(alice)).toHaveCount(2);
  await alice.getByRole('button', { name: 'Start' }).click();
  await expect(bob.getByRole('button', { name: 'Ready', exact: true })).toBeVisible();

  // Whoever comes now can watch.
  await carol.getByRole('link', { name: 'Match-3 Battle' }).click();
  const running = openRooms(carol).filter({ hasText: codeOf(alice) });
  await expect(running).toContainText('2 players');
  await expect(running).toContainText('playing');
  await running.getByRole('button', { name: /^Watch/ }).click();
  await expect(carol.getByText('You are watching.')).toBeVisible();

  // Leaving leads back to the game.
  await carol.getByRole('button', { name: 'Leave room' }).click();
  await expect(running).toBeVisible();
  for (const page of [alice, bob]) await page.getByRole('button', { name: 'Leave room' }).click();
  await expect(running).toHaveCount(0);
});

test('a room moves to the list of the game that the host chooses', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  for (const page of [alice, bob]) await page.goto('./');
  await createRoom(alice, 'Poker');
  await expect(players(alice)).toHaveCount(1);
  const room = openRooms(bob).filter({ hasText: codeOf(alice) });
  await bob.getByRole('link', { name: 'Poker' }).click();
  await expect(room).toBeVisible();

  await alice.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Word Spies');
  await expect(room).toHaveCount(0);
  await bob.getByRole('button', { name: 'All games' }).click();
  await bob.getByRole('link', { name: 'Word Spies' }).click();
  await expect(room).toBeVisible();

  // The list is back after a reload, which is a new connection.
  await bob.reload();
  await expect(room).toBeVisible();
});

test('a link to a game that does not exist leads to all games', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  for (const id of ['nope', 'constructor', '%3Cimg%20src=x%3E']) {
    await page.goto(`./#/g/${id}`);
    await expect(page.getByRole('heading', { name: 'Choose a game' })).toBeVisible();
  }
});

test('the focus stays with a room that moves in the list, until it is gone', async ({ openPlayers }) => {
  const [alice, bob, carol, dan] = await openPlayers(4);
  for (const page of [alice, bob, dan]) await page.goto('./');
  await createRoom(alice, 'Poker');
  await createRoom(bob, 'Poker');
  await carol.goto(bob.url());
  await expect(players(bob)).toHaveCount(2);

  await dan.getByRole('link', { name: 'Poker' }).click();
  const room = openRooms(dan).filter({ hasText: codeOf(bob) });
  await room.getByRole('button', { name: /^Join/ }).focus();
  // It now comes after the one of Alice.
  await bob.getByRole('button', { name: 'Start' }).click();
  await expect(room).toContainText('playing');
  await expect(room.getByRole('button', { name: /^Watch/ })).toBeFocused();
  for (const page of [bob, carol]) await page.getByRole('button', { name: 'Leave room' }).click();
  await expect(room).toHaveCount(0);
  await expect(dan.getByRole('heading', { name: 'Open rooms' })).toBeFocused();
});
