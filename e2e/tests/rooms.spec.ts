import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');

/** Creates a room and gives its code. */
async function createRoom(page: Page): Promise<string> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Create a room' }).click();
  const heading = page.getByRole('heading', { name: /^Room / });
  await expect(heading).toHaveText(/^Room [A-Z0-9]{6}$/);
  return (await heading.innerText()).replace('Room ', '');
}

test('players join by code and by link, and everyone sees who is there', async ({
  openPlayers,
}) => {
  const [alice, bob, carol] = await openPlayers(3);
  const code = await createRoom(alice);
  await expect(alice).toHaveURL(new RegExp(`#/r/${code}$`));
  await expect(players(alice)).toHaveCount(1);

  await bob.goto('./');
  await bob.getByLabel('Room code').fill(` ${code.toLowerCase()} `);
  await bob.getByRole('button', { name: 'Join' }).click();
  await carol.goto(`./#/r/${code.toLowerCase()}`);
  for (const page of [alice, bob, carol]) await expect(players(page)).toHaveCount(3);

  await bob.getByRole('button', { name: 'Leave room' }).click();
  await expect(bob.getByRole('button', { name: 'Create a room' })).toBeVisible();
  for (const page of [alice, carol]) await expect(players(page)).toHaveCount(2);

  await carol.reload();
  await expect(players(carol)).toHaveCount(2);
  await carol.close();
  await expect(players(alice).last()).toContainText('offline');
});

test('back and forward leave and rejoin the room', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  const code = await createRoom(alice);
  await bob.goto('./');
  await bob.goto(`./#/r/${code}`);
  await expect(players(alice)).toHaveCount(2);

  await bob.goBack();
  await expect(players(alice)).toHaveCount(1);
  await bob.goForward();
  await expect(players(alice)).toHaveCount(2);
  await expect(players(bob)).toHaveCount(2);
});

test('going straight from one room to another moves the player', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  const [first, second] = [await createRoom(alice), await createRoom(bob)];
  await carol.goto(`./#/r/${first}`);
  await expect(players(alice)).toHaveCount(2);

  await carol.goto(`./#/r/${second}`);
  await expect(players(bob)).toHaveCount(2);
  await expect(players(alice)).toHaveCount(1);
  await expect(carol.getByRole('heading', { name: `Room ${second}` })).toBeVisible();
});

for (const code of ['BCDFGH', 'nope', '%3Cimg%20src=x%3E']) {
  test(`a link to an unknown room says so: ${code}`, async ({ openPlayers }) => {
    const [page] = await openPlayers(1);
    await page.goto(`./#/r/${code}`);
    await expect(page.getByRole('alert')).toContainText('This room does not exist.');

    await page.getByRole('button', { name: 'Back to home' }).click();
    await expect(page.getByRole('button', { name: 'Create a room' })).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}

test('text that is not a room code is refused on the home page', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  await page.goto('./');
  await page.getByLabel('Room code').fill('hello');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('alert')).toContainText('That is not a room code.');
});
