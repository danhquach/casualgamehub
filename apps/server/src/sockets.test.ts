import { errorSchema, type Ack, type ErrorCode } from '@hub/protocol';
import type { Socket } from 'socket.io-client';
import { afterEach, expect, test, vi } from 'vitest';
import { MAX_PAYLOAD_BYTES } from './sockets';
import { disconnected, open, ORIGIN, startServer, type Client } from './test-server';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Sends anything, ignoring the message types, and waits for the acknowledgement. */
function send(client: Client, name: string, ...args: unknown[]): Promise<Ack<'ping'>> {
  return (client as Socket).timeout(2000).emitWithAck(name, ...args);
}

function connectError(client: Client): Promise<string> {
  return new Promise((resolve, reject) => {
    client.once('connect_error', (error) => resolve(error.message));
    client.once('connect', () => reject(new Error('connected')));
  });
}

const pong = { ok: true, data: {} };
const failure = (code: ErrorCode) => ({ ok: false, error: { code, message: expect.any(String) } });

test('a valid message is acknowledged', async () => {
  const client = open((await startServer()).url);
  expect(await client.emitWithAck('ping', {})).toEqual(pong);
});

test('/healthz still responds with sockets attached', async () => {
  const res = await fetch(`${(await startServer()).url}/healthz`);
  expect(res.status).toBe(200);
});

test.each<[string, ErrorCode, string, unknown[]]>([
  ['no data', 'invalid_message', 'ping', []],
  ['null', 'invalid_message', 'ping', [null]],
  ['a string', 'invalid_message', 'ping', ['<script>alert(1)</script>']],
  ['an array', 'invalid_message', 'ping', [[]]],
  ['an unknown key', 'invalid_message', 'ping', [{ admin: true }]],
  ['a __proto__ key', 'invalid_message', 'ping', [JSON.parse('{"__proto__":{"admin":true}}')]],
  ['an extra argument', 'invalid_message', 'ping', [{}, {}]],
  ['an unknown name', 'unknown_message', 'nope', [{}]],
  ['a name from Object.prototype', 'unknown_message', 'constructor', [{}]],
  ['the name __proto__', 'unknown_message', '__proto__', [{}]],
  ['the name error', 'unknown_message', 'error', [{}]],
  ['an invisible character in the name', 'unknown_message', 'ping\u{200b}', [{}]],
])('%s gets a typed error and the connection survives', async (_, code, name, args) => {
  const client = open((await startServer()).url);
  const result = await send(client, name, ...args);

  expect(result).toEqual(failure(code));
  expect(errorSchema.safeParse(!result.ok && result.error).success).toBe(true);
  expect(({} as { admin?: unknown }).admin).toBeUndefined();
  expect(await send(client, 'ping', {})).toEqual(pong);
});

test('errors never repeat what the client sent', async () => {
  const client = open((await startServer()).url);
  const results = [
    await send(client, 'SECRET', {}),
    await send(client, 'ping', { SECRET: 'SECRET' }),
  ];
  expect(JSON.stringify(results)).not.toContain('SECRET');
});

test('an invalid message without an acknowledgement gets a "rejected" message', async () => {
  const client = open((await startServer()).url);
  const rejected = new Promise((resolve) => client.once('rejected', resolve));
  (client as Socket).emit('nope');
  expect(await rejected).toEqual(failure('unknown_message').error);
});

test.each([
  [
    'throws',
    () => {
      throw new Error('SECRET');
    },
  ],
  ['rejects', () => Promise.reject(new Error('SECRET'))],
])('a handler that %s gives an internal error without details', async (_, ping) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const client = open((await startServer({ handlers: { ping } })).url);
  const result = await send(client, 'ping', {});

  expect(result).toEqual(failure('internal'));
  expect(JSON.stringify(result)).not.toContain('SECRET');
  expect(log).toHaveBeenCalledOnce();
  expect(client.connected).toBe(true);
});

test('messages over the limit are rejected, for that connection only', async () => {
  const { url } = await startServer({ messageLimit: { burst: 2, perSecond: 0 } });
  const [limited, other] = [open(url), open(url)];

  expect(await send(limited, 'ping', {})).toEqual(pong);
  // Invalid messages count too.
  expect(await send(limited, 'nope')).toEqual(failure('unknown_message'));
  expect(await send(limited, 'ping', {})).toEqual(failure('rate_limited'));
  expect(await send(other, 'ping', {})).toEqual(pong);
});

test('leaving and rejoining does not reset the message limit', async () => {
  const { url, io } = await startServer({ messageLimit: { burst: 1, perSecond: 0 } });
  const client = open(url);
  expect(await send(client, 'ping', {})).toEqual(pong);

  // Socket.IO's "disconnect" and "connect" packets, on the same connection.
  const serverSocket = io.sockets.sockets.get(client.id!)!;
  const left = new Promise((resolve) => serverSocket.once('disconnect', resolve));
  client.io.engine.write('1');
  await left;
  const rejoined = new Promise<void>((resolve) => client.once('connect', resolve));
  client.io.engine.write('0');
  await rejoined;
  expect(await send(client, 'ping', {})).toEqual(failure('rate_limited'));
});

test('a message queued behind a disconnect is not handled', async () => {
  const ping = vi.fn(() => ({}));
  const { url, io } = await startServer({ handlers: { ping } });
  const client = open(url);
  await send(client, 'ping', {});

  const left = new Promise((resolve) => {
    io.sockets.sockets.get(client.id!)!.once('disconnect', () => setImmediate(resolve));
  });
  // One TCP write, so the server reads both before it handles the first.
  client.io.engine.transport.send([
    { type: 'message', data: '1' },
    { type: 'message', data: '2["ping",{}]' },
  ]);
  await left;
  expect(ping).toHaveBeenCalledOnce();
});

test('packets that are not messages count towards the packet limit', async () => {
  const client = open((await startServer({ packetLimit: { burst: 10, perSecond: 0 } })).url);
  await send(client, 'ping', {});

  const closed = disconnected(client);
  client.io.engine.transport.send(Array.from({ length: 20 }, () => ({ type: 'pong' as const })));
  await closed;
});

test('a flood of packets closes the connection, and others are unaffected', async () => {
  const { url } = await startServer({ packetLimit: { burst: 10, perSecond: 0 } });
  const [flooder, other] = [open(url), open(url)];
  await send(flooder, 'ping', {});

  const closed = disconnected(flooder);
  for (let i = 0; i < 20; i++) (flooder as Socket).emit('ping', {});
  await closed;
  expect(await send(other, 'ping', {})).toEqual(pong);
});

test('a message over the size limit closes the connection, and others are unaffected', async () => {
  const { url } = await startServer();
  const [big, other] = [open(url), open(url)];

  expect(await send(big, 'ping', 'x'.repeat(MAX_PAYLOAD_BYTES - 100))).toEqual(
    failure('invalid_message'),
  );
  const closed = disconnected(big);
  (big as Socket).emit('ping', 'x'.repeat(MAX_PAYLOAD_BYTES));
  await closed;
  expect(await send(other, 'ping', {})).toEqual(pong);
});

test.each([
  ['one attachment', [Buffer.from('x')]],
  ['attachments that add up to more than the size limit', Array(10).fill(Buffer.alloc(15_000))],
])('binary data closes the connection: %s', async (_, args) => {
  const client = open((await startServer()).url);
  await send(client, 'ping', {});

  const closed = disconnected(client);
  (client as Socket).emit('ping', ...args);
  await closed;
});

test('refuses a second transport for an existing connection', async () => {
  const { url } = await startServer();
  const client = open(url);
  await send(client, 'ping', {});

  const second = new WebSocket(
    `${url.replace('http', 'ws')}/socket.io/?EIO=4&transport=websocket&sid=${client.io.engine.id}`,
  );
  const result = await new Promise((resolve) => {
    second.onopen = () => resolve('open');
    second.onerror = () => resolve('refused');
  });
  second.close();

  expect(result).toBe('refused');
  expect(await send(client, 'ping', {})).toEqual(pong);
});

test.each([
  ['not a packet', 'garbage'],
  ['broken JSON', '2["ping",{'],
  ['a reserved event', '2["disconnect",{}]'],
  ['a numeric name', '21[7,{}]'],
  ['a huge attachment count', '5999999999-["ping",{}]'],
  ['deep nesting', `2["ping",${'['.repeat(8000)}${']'.repeat(8000)}]`],
])('raw input does not crash the server: %s', async (_, packet) => {
  const { url } = await startServer();
  const raw = open(url);
  await send(raw, 'ping', {});
  const { engine } = raw.io;
  engine.write(packet);
  // Resolves once the server has read the packet: it answers, or closes the connection.
  await Promise.race([disconnected(raw), send(raw, 'ping', {})]);

  expect(await send(open(url), 'ping', {})).toEqual(pong);
});

test.each([
  ['another site', 'https://evil.example'],
  ['a longer host with the same start', `${ORIGIN}.evil.example`],
  ['another scheme', 'http://play.example'],
  ['a sandboxed page', 'null'],
  ['no origin', null],
])('refuses connections from %s', async (_, origin) => {
  expect(await connectError(open((await startServer()).url, origin))).toBeTruthy();
});

test('refuses long polling', async () => {
  expect(await connectError(open((await startServer()).url, ORIGIN, 'polling'))).toBeTruthy();
});
