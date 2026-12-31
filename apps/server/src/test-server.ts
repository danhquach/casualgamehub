import type { AddressInfo } from 'node:net';
import type { ClientToServerEvents, ServerToClientEvents } from '@hub/protocol';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach } from 'vitest';
import { createApp } from './app';
import { attachSockets, type HubServer, type SocketOptions } from './sockets';

/** Real servers and clients for tests. Everything is closed after each test. */

export const ORIGIN = 'https://play.example';
const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

export async function startServer(
  options: Partial<SocketOptions> = {},
): Promise<{ url: string; io: HubServer }> {
  const app = createApp();
  const io = attachSockets(app, { allowedOrigins: [ORIGIN], ...options });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => io.close());
  return { url: `http://127.0.0.1:${(app.address() as AddressInfo).port}`, io };
}

export type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

export function open(url: string, origin: string | null = ORIGIN, transport = 'websocket'): Client {
  const client: Client = connect(url, {
    transports: [transport],
    extraHeaders: origin === null ? {} : { origin },
    forceNew: true,
    reconnection: false,
  });
  cleanup.push(() => client.disconnect());
  return client;
}

export function disconnected(client: Client): Promise<string> {
  return new Promise((resolve) => client.once('disconnect', resolve));
}
