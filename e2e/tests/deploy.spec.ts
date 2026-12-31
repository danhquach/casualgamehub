import { controlNetwork, RECONNECT } from '../network';
import { expect, test } from '../players';

test('while the server wakes up the page says so, then connects by itself', async ({
  openPlayers,
}) => {
  const [page] = await openPlayers(1);
  const network = await controlNetwork(page);
  network.disconnect();
  await page.goto('./');
  const status = page.getByRole('status');
  await expect(status).toHaveText('Connecting to the server…');
  await expect(status).toContainText('Waking up the server…', { timeout: 10_000 });

  network.restore();
  await expect(status).toHaveText('Server: online', RECONNECT);
  await expect(page.getByRole('button', { name: 'Create a room' })).toBeEnabled();
});

test('a page older than the server asks for a refresh', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  let serverIsNewer = true;
  await page.routeWebSocket(/socket\.io/, (client) => {
    client.connectToServer().onMessage((message) => {
      const newer = serverIsNewer && String(message).startsWith('42["version"');
      client.send(newer ? '42["version",{"version":"newer"}]' : message);
    });
  });
  await page.goto('./');
  await expect(page.getByRole('status')).toContainText('There is a new version.');

  serverIsNewer = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('status')).toHaveText('Server: online');
});
