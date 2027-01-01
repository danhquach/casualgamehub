import { errorSchema, type Ack, type ErrorCode } from '@hub/protocol';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Log } from './log';
import { MAX_PAYLOAD_BYTES } from './sockets';
import { disconnected, hello, open, ORIGIN, startServer, type Client } from './test-server';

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
  const lines: string[] = [];
  const log = new Log((line) => lines.push(line));
  const client = open((await startServer({ handlers: { ping }, log })).url);
  const result = await send(client, 'ping', {});

  expect(result).toEqual(failure('internal'));
  expect(JSON.stringify(result)).not.toContain('SECRET');
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0]!)).toMatchObject({ level: 'error', message: 'ping' });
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

test('tells every client its version first', async () => {
  const { url } = await startServer({ version: 'abc123' });
  const client = open(url);
  const first = await new Promise((resolve) =>
    (client as Socket).onAny((...message) => resolve(message)),
  );
  expect(first).toEqual(['version', { version: 'abc123' }]);
});

describe('limits per address', () => {
  const HEADER = 'cf-connecting-ip';
  const NO_LIMIT = { burst: 1000, perSecond: 1000 };
  const LIMITS = {
    total: 100,
    perAddress: 100,
    connects: NO_LIMIT,
    rooms: NO_LIMIT,
    passwords: NO_LIMIT,
    reports: NO_LIMIT,
  };
  const from = (url: string, address: string) =>
    open(url, ORIGIN, 'websocket', { [HEADER]: address });
  const connected = (client: Client) =>
    new Promise<boolean>((resolve) => {
      client.once('connect', () => resolve(true));
      client.once('connect_error', () => resolve(false));
    });

  test('caps open connections, and a closed one makes room', async () => {
    const { url } = await startServer({
      clientIpHeader: HEADER,
      addressLimits: { ...LIMITS, perAddress: 2 },
    });
    const first = from(url, '192.0.2.1');
    expect(await connected(first)).toBe(true);
    expect(await connected(from(url, '192.0.2.1'))).toBe(true);
    expect(await connected(from(url, '192.0.2.1'))).toBe(false);
    expect(await connected(from(url, '192.0.2.2'))).toBe(true);

    first.disconnect();
    await vi.waitFor(async () => expect(await connected(from(url, '192.0.2.1'))).toBe(true));
  });

  test('a made-up header does not help when there is no proxy', async () => {
    const { url } = await startServer({ addressLimits: { ...LIMITS, perAddress: 1 } });
    expect(await connected(from(url, '192.0.2.1'))).toBe(true);
    expect(await connected(from(url, '192.0.2.2'))).toBe(false);
  });

  test('refused origins do not use up the limit', async () => {
    const { url } = await startServer({ addressLimits: { ...LIMITS, perAddress: 1 } });
    for (let i = 0; i < 3; i++) {
      expect(await connected(open(url, 'https://evil.example'))).toBe(false);
    }
    expect(await connected(open(url))).toBe(true);
  });

  test('connecting again does not allow more guesses at room codes', async () => {
    const { url } = await startServer({
      addressLimits: { ...LIMITS, rooms: { burst: 2, perSecond: 0.001 } },
    });
    const guess = async () => {
      const client = open(url);
      await hello(client, null);
      const ack = await client.emitWithAck('joinRoom', { code: 'BCDFGH' });
      client.disconnect();
      return ack.ok || ack.error.code;
    };
    expect([await guess(), await guess(), await guess()]).toEqual([
      'room_not_found',
      'room_not_found',
      'rate_limited',
    ]);
  });

  test('a password cannot be guessed quickly, also not over several connections', async () => {
    const { url } = await startServer({
      addressLimits: { ...LIMITS, passwords: { burst: 3, perSecond: 0.001 } },
    });
    const host = open(url);
    await hello(host, null);
    const created = await host.emitWithAck('createRoom', { password: 'right' });
    const { code } = (created as { data: { code: string } }).data;
    const guess = async (password?: string) => {
      const client = open(url);
      await hello(client, null);
      const ack = await client.emitWithAck('joinRoom', { code, password });
      client.disconnect();
      return ack.ok || ack.error.code;
    };
    expect([await guess('a'), await guess('b')]).toEqual(['wrong_password', 'wrong_password']);
    // Also the right one, so the answer says nothing.
    expect(await guess('right')).toBe('rate_limited');
    expect(await guess()).toBe('password_needed');
    // Setting one takes time, too. Removing it does not.
    const set = async (password: string | null) =>
      (await host.emitWithAck('setPassword', { password })).ok;
    expect([await set('new'), await set(null)]).toEqual([false, true]);
    expect(await guess()).toBe(true);
  });

  test('can be off', async () => {
    const { url } = await startServer({ addressLimits: null });
    const all = await Promise.all(Array.from({ length: 50 }, () => connected(open(url))));
    expect(all).not.toContain(false);
  });
});
