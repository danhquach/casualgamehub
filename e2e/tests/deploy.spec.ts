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
  await expect(page.getByRole('heading', { name: 'There is a new version' })).toBeVisible();

  serverIsNewer = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('status')).toHaveText('Server: online');
});

test('the page runs only its own scripts and connects only to its server', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('status')).toHaveText('Server: online');
  const blocked = page.evaluate(() => {
    const found: string[] = [];
    const both = new Promise<string[]>((resolve) => {
      addEventListener('securitypolicyviolation', ({ effectiveDirective }) => {
        if (found.push(effectiveDirective) === 2) resolve(found.sort());
      });
    });
    const script = document.createElement('script');
    script.textContent = 'document.title = "attacked"';
    document.head.append(script);
    fetch('https://attacker.example/').catch(() => {});
    return both;
  });
  expect(await blocked).toEqual(['connect-src', 'script-src-elem']);
  await expect(page).toHaveTitle('Casual Game Hub');
});

test('players in a room are warned before the server stops, and told what happened', async ({
  openPlayers,
}) => {
  const [page] = await openPlayers(1);
  let serverIsNewer = false;
  let send: (message: string) => void = () => {};
  let cut = () => {};
  await page.routeWebSocket(/socket\.io/, (client) => {
    const server = client.connectToServer();
    server.onMessage((message) => {
      const newer = serverIsNewer && String(message).startsWith('42["version"');
      client.send(newer ? '42["version",{"version":"newer"}]' : message);
    });
    send = (message) => client.send(message);
    cut = () => {
      void client.close();
      void server.close();
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Create a room' }).click();
  await expect(page.getByRole('heading', { name: /^Room / })).toBeVisible();

  send('42["closing",{"msLeft":90000}]');
  await expect(page.getByRole('alert')).toContainText('The server restarts soon');
  await expect(page.getByRole('timer')).toHaveText(/^Time left: 1:(30|2\d)$/);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Leave room' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });

  serverIsNewer = true;
  cut();
  await expect(page.getByRole('heading', { name: 'Your room is gone' })).toBeVisible(RECONNECT);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('heading', { name: 'There is a new version' })).toBeVisible();
  await expect(page.getByText('gone')).toBeHidden();

  // The new page still has the link to the old room.
  serverIsNewer = false;
  await page.goto('./#/r/BCDFGH');
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('or it is gone. Rooms end when');
});
