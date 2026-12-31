import { EventEmitter } from 'node:events';
import { clientMessages, tokenSchema, type ClientReply } from '@hub/protocol';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Identities } from './identities';
import type { HubSocket } from './sockets';
import { disconnected, open, startServer, type Client } from './test-server';

afterEach(() => {
  vi.restoreAllMocks();
});

async function hello(client: Client, token: string | null): Promise<ClientReply<'hello'>> {
  const ack = await client.timeout(2000).emitWithAck('hello', { token });
  if (!ack.ok) throw new Error(ack.error.code);
  return ack.data;
}

test('a first visit gets a player and a 128-bit token', async () => {
  const { url } = await startServer();
  const reply = await hello(open(url), null);

  expect(clientMessages.hello.reply.parse(reply)).toEqual(reply);
  expect(Buffer.from(reply.token, 'base64url')).toHaveLength(16);
  expect(JSON.stringify(reply.me)).not.toContain(reply.token);
});

test('different visitors are different players', async () => {
  const { url } = await startServer();
  const [a, b] = [await hello(open(url), null), await hello(open(url), null)];
  expect(a.token).not.toBe(b.token);
  expect(a.me.playerId).not.toBe(b.me.playerId);
});

test('coming back with the token gives the same player', async () => {
  const { url } = await startServer();
  const client = open(url);
  const first = await hello(client, null);
  client.disconnect();

  expect(await hello(open(url), first.token)).toEqual(first);
});

test('repeating hello on one connection does not make more players', async () => {
  const { url } = await startServer();
  const client = open(url);
  const first = await hello(client, null);
  expect(await hello(client, null)).toEqual(first);
  expect(await hello(client, 'something else')).toEqual(first);
});

test('leaving and rejoining on one connection does not make more players', async () => {
  const { url, io } = await startServer();
  const client = open(url);
  const first = await hello(client, null);

  // Socket.IO's "disconnect" and "connect" packets, on the same connection.
  const left = new Promise((resolve) => {
    io.sockets.sockets.get(client.id!)!.once('disconnect', resolve);
  });
  client.io.engine.write('1');
  await left;
  const rejoined = new Promise<void>((resolve) => client.once('connect', resolve));
  client.io.engine.write('0');
  await rejoined;

  expect(await hello(client, null)).toEqual(first);
});

test.each([
  ['unknown', 'A'.repeat(22)],
  ['empty', ''],
  ['too long', 'A'.repeat(10_000)],
  ['a property name', '__proto__'],
  ['HTML', '<img src=x onerror=alert(1)>'],
  ['a query', "' OR 1=1 --"],
  ['invisible characters', '\u{202e}\u{200b}'],
])('a token that is %s gets a new player', async (_, token) => {
  const { url } = await startServer();
  const reply = await hello(open(url), token);
  expect(tokenSchema.safeParse(reply.token).success).toBe(true);
  expect(reply.token).not.toBe(token);
});

test.each([[undefined], [7], [{}], [['x']], [true]])(
  'a token that is not text is rejected: %j',
  async (token) => {
    const { url } = await startServer();
    await expect(hello(open(url), token as never)).rejects.toThrow('invalid_message');
  },
);

test('the newest connection takes over and the older one is told', async () => {
  const { url } = await startServer();
  const older = open(url);
  const first = await hello(older, null);
  const replaced = new Promise((resolve) => older.once('replaced', resolve));
  const closed = disconnected(older);

  const newer = open(url);
  expect(await hello(newer, first.token)).toEqual(first);
  expect(await replaced).toEqual({});
  await closed;

  // And back again.
  expect(await hello(open(url), first.token)).toEqual(first);
});

test('the token reaches no other player and no log', async () => {
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
  const { url } = await startServer();
  const [alice, bob] = [open(url), open(url)];
  const seenByBob: unknown[] = [];
  bob.io.on('packet', (packet) => seenByBob.push(packet));

  await hello(bob, null);
  const { token } = await hello(alice, null);
  await hello(open(url), token);
  await hello(bob, null);

  expect(seenByBob).not.toHaveLength(0);
  expect(JSON.stringify(seenByBob)).not.toContain(token);
  expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(token);
});

describe('forgetting players', () => {
  function fakeSocket() {
    const socket = Object.assign(new EventEmitter(), {
      conn: {},
      disconnect: () => socket.emit('disconnect'),
    });
    return socket as unknown as HubSocket;
  }

  test('past the limit, the one who has been offline longest goes first', () => {
    const identities = new Identities(2);
    const visit = (token: string | null = null) => {
      const socket = fakeSocket();
      return { socket, ...identities.hello(socket, token) };
    };
    const [online, a, b, c] = [visit(), visit(), visit(), visit()];
    a.socket.disconnect();
    b.socket.disconnect();
    // Coming back and leaving again makes A the most recent.
    visit(a.token).socket.disconnect();
    c.socket.disconnect();

    expect(visit(b.token).me).not.toEqual(b.me);
    expect(visit(a.token).me).toEqual(a.me);
    expect(visit(c.token).me).toEqual(c.me);
    expect(visit(online.token).me).toEqual(online.me);
  });

  test('a forgotten player who rejoins gets a token that works', () => {
    const identities = new Identities(0);
    const socket = fakeSocket();
    const first = identities.hello(socket, null);
    socket.disconnect();

    const again = identities.hello(socket, null);
    expect(again.token).not.toBe(first.token);
    expect(identities.hello(fakeSocket(), again.token)).toEqual(again);
  });

  test('a replaced connection does not take the player offline', () => {
    const identities = new Identities(0);
    const first = identities.hello(fakeSocket(), null);
    identities.hello(fakeSocket(), first.token);
    expect(identities.hello(fakeSocket(), first.token)).toEqual(first);
  });
});
