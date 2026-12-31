import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const badge = (page: Page) => page.getByText(/^You are /);

/** Name, colour and avatar as the page shows them. */
async function identity(page: Page): Promise<string> {
  await expect(page.getByRole('status')).toHaveText('Server: online');
  return badge(page).innerHTML();
}

test('a player keeps their name, colour and avatar after a reload', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  await page.goto('/');
  const before = await identity(page);

  await page.reload();
  expect(await identity(page)).toBe(before);
});

test('a damaged token gives a working new player', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  await page.goto('/');
  await identity(page);

  await page.evaluate(() => localStorage.setItem('hub.token', '<b>broken</b>'));
  await page.reload();
  await identity(page);
  expect(await page.evaluate(() => localStorage.getItem('hub.token'))).toMatch(/^[\w-]{22}$/);
});

test('an older tab that reconnects does not take the player back', async ({ openPlayers }) => {
  const [first] = await openPlayers(1);
  let network = true;
  let drop = () => {};
  await first.routeWebSocket(/socket\.io/, async (page) => {
    if (!network) return page.close();
    const server = page.connectToServer();
    drop = () => {
      network = false;
      void page.close();
      void server.close();
    };
  });
  await first.goto('/');
  const player = await identity(first);
  drop();
  await expect(first.getByRole('status')).toHaveText('Server: offline');

  const second = await first.context().newPage();
  await second.goto('/');
  expect(await identity(second)).toBe(player);

  network = true;
  await expect(first.getByRole('status')).toHaveText('You are playing in another tab.');
  expect(await identity(second)).toBe(player);
});

test('two tabs opened together end up as one player', async ({ openPlayers }) => {
  const [first] = await openPlayers(1);
  let sendReply: (() => void) | undefined;
  await first.routeWebSocket(/socket\.io/, (page) => {
    page.connectToServer().onMessage((message) => {
      // Hold back the reply to hello ("43" is an acknowledgement), which has the first tab's token.
      if (String(message).startsWith('43')) sendReply = () => page.send(message);
      else page.send(message);
    });
  });
  await first.goto('/');
  await expect.poll(() => sendReply).toBeDefined();

  const second = await first.context().newPage();
  await second.goto('/');
  const player = await identity(second);
  sendReply?.();
  await expect(first.getByRole('status')).toHaveText('You are playing in another tab.');

  await second.reload();
  expect(await identity(second)).toBe(player);
});

test('the newest tab takes over, and the older one can take the player back', async ({
  openPlayers,
}) => {
  const [first] = await openPlayers(1);
  await first.goto('/');
  const player = await identity(first);

  const second = await first.context().newPage();
  await second.goto('/');
  expect(await identity(second)).toBe(player);
  await expect(first.getByRole('status')).toHaveText('You are playing in another tab.');

  await first.getByRole('button', { name: 'Play here instead' }).click();
  expect(await identity(first)).toBe(player);
  await expect(second.getByRole('status')).toHaveText('You are playing in another tab.');
});
