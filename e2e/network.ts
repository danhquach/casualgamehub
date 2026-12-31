import type { Page } from '@playwright/test';

/** For the first check after restore(): the page waits up to 5 seconds between tries. */
export const RECONNECT = { timeout: 15_000 };

/**
 * Lets a test cut the page's connection to the game server, or make it slow: `delay` is in
 * milliseconds for each way. Call before opening the page.
 */
export async function controlNetwork(page: Page, delay = 0) {
  let connected = true;
  let cut = () => {};
  await page.routeWebSocket(/socket\.io/, (client) => {
    if (!connected) return void client.close();
    const server = client.connectToServer();
    if (delay > 0) {
      // Timers of the same length go off in order, so messages do, too.
      client.onMessage((message) => void setTimeout(() => server.send(message), delay));
      server.onMessage((message) => void setTimeout(() => client.send(message), delay));
    }
    cut = () => {
      void client.close();
      void server.close();
    };
  });
  return {
    disconnect() {
      connected = false;
      cut();
    },
    /** The page then reconnects by itself. */
    restore() {
      connected = true;
    },
  };
}
