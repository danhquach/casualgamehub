import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { ClientReply, ClientToServerEvents, ServerToClientEvents } from '@hub/protocol';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach } from 'vitest';
import { createApp } from './app';
import { Log } from './log';
import { attachSockets, type HubSocket, type SocketOptions } from './sockets';

/** Real servers and clients for tests. Everything is closed after each test. */

export const ORIGIN = 'https://play.example';
const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

export async function startServer(
  options: Partial<SocketOptions> = {},
): Promise<{ url: string; io: ReturnType<typeof attachSockets> }> {
  const app = createApp('test', () => io.metrics());
  const io = attachSockets(app, {
    allowedOrigins: [ORIGIN],
    version: 'test',
    log: new Log(() => {}),
    ...options,
  });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => io.close());
  return { url: `http://127.0.0.1:${(app.address() as AddressInfo).port}`, io };
}

export type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

export function open(
  url: string,
  origin: string | null = ORIGIN,
  transport = 'websocket',
  headers: Record<string, string> = {},
): Client {
  const client: Client = connect(url, {
    transports: [transport],
    extraHeaders: origin === null ? headers : { origin, ...headers },
    forceNew: true,
    reconnection: false,
  });
  cleanup.push(() => client.disconnect());
  return client;
}

export async function hello(client: Client, token: string | null): Promise<ClientReply<'hello'>> {
  const ack = await client.timeout(2000).emitWithAck('hello', { token });
  if (!ack.ok) throw new Error(ack.error.code);
  return ack.data;
}

/** Just enough of a server socket to test a class without a network. */
export function fakeSocket(address = '192.0.2.1'): HubSocket {
  const socket = Object.assign(new EventEmitter(), {
    conn: {},
    data: { address },
    disconnect: () => socket.emit('disconnect'),
  });
  return socket as unknown as HubSocket;
}

export function disconnected(client: Client): Promise<string> {
  return new Promise((resolve) => client.once('disconnect', resolve));
}
