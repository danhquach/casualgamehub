import { SOCKET_PATH } from '@hub/protocol';
import { expect, test } from '../players';

test('the page can open a socket to the server', async ({ openPlayers }) => {
  const [page] = await openPlayers(1);
  await page.goto('./');

  const firstPacket = await page.evaluate(
    (path) =>
      new Promise<string>((resolve) => {
        const socket = new WebSocket(`${path}/?EIO=4&transport=websocket`);
        socket.onmessage = (event) => resolve(String(event.data));
        socket.onclose = () => resolve('closed');
      }),
    SOCKET_PATH,
  );

  // Engine.IO's "open" packet.
  expect(firstPacket).toMatch(/^0\{/);
});
