import { randomUUID } from 'node:crypto';
import { game as counter } from '@hub/game-sdk/fixtures/counter';
import { MAX_REPORT_LENGTH, type ClientData, type ClientMessage } from '@hub/protocol';
import type { Socket } from 'socket.io-client';
import { expect, test, vi } from 'vitest';
import { Log } from './log';
import type { Match } from './match';
import type { SocketOptions } from './sockets';
import { hello, open, startServer, type Client } from './test-server';

/** What the owner can see of a running server: the log and the numbers. */

async function start(options: Partial<SocketOptions> = {}) {
  const lines: string[] = [];
  const log = new Log((line) => lines.push(line));
  const game = {
    ...counter,
    viewFor: (state: { total: number }) => {
      if (state.total > 0) throw new Error('broken game');
      return { total: state.total };
    },
  } as unknown as ConstructorParameters<typeof Match>[0];
  const { url } = await startServer({ games: [game], log, ...options });
  return {
    url,
    lines,
    logged: () =>
      lines.map((line) => {
        const { time, ...rest } = JSON.parse(line) as Record<string, unknown>;
        expect(time).toEqual(expect.any(String));
        return rest;
      }),
    metrics: async () =>
      (await (await fetch(`${url}/metrics`)).json()) as Record<string, unknown>,
  };
}

/** Gives the answer, or the error code. */
async function send<M extends ClientMessage>(client: Client, name: M, data: ClientData<M>) {
  const ack = await (client as Socket).timeout(2000).emitWithAck(name, data);
  return ack.ok ? ack.data : ack.error.code;
}

/** Two players in a match, and someone who is not in the room. */
async function startMatch(options: Partial<SocketOptions> = {}) {
  const server = await start(options);
  const { url } = server;
  const [alice, bob, visitor] = [open(url), open(url), open(url)];
  const { token } = await hello(alice, null);
  await hello(bob, null);
  await hello(visitor, null);
  const { code: room } = (await send(alice, 'createRoom', {})) as { code: string };
  await send(bob, 'joinRoom', { code: room });
  const matches: string[] = [];
  bob.on('view', ({ matchId }) => matches.push(matchId));
  await send(alice, 'chooseGame', { game: { id: 'counter', config: { target: 20 } } });
  await send(alice, 'startMatch', {});
  await vi.waitFor(() => expect(matches).toHaveLength(1));
  return { ...server, alice, bob, visitor, token, room, match: matches[0]! };
}

test('a server without players', async () => {
  const { metrics } = await start();
  const empty = { connections: 0, rooms: 0, players: 0, matches: 0, errors: {} };
  expect(await metrics()).toMatchObject(empty);
});

test('the life of a room and a match, in the log and in numbers', async () => {
  const { lines, logged, metrics, alice, bob, token, room, match } = await startMatch();
  expect(await metrics()).toMatchObject({ connections: 3, rooms: 1, players: 2, matches: 1 });

  const action = { matchId: match, actionId: randomUUID(), payload: { add: 3 } };
  expect(await send(alice, 'action', action)).toBe('internal');
  bob.disconnect();
  await vi.waitFor(async () =>
    expect(await metrics()).toMatchObject({
      connections: 2,
      rooms: 1,
      players: 1,
      matches: 0,
      errors: { 'match failed': 1 },
    }),
  );
  const ids = { room, match, game: 'counter' };
  expect(logged()).toEqual([
    { level: 'info', event: 'room created', room },
    { level: 'info', event: 'match started', players: 2, ...ids },
    {
      level: 'error',
      event: 'match failed',
      error: expect.stringContaining('Error: broken game\n'),
      ...ids,
    },
    { level: 'info', event: 'match ended', status: 'failed', ...ids },
  ]);
  expect(lines.join()).not.toContain(token);
});

test('only rooms with someone online count', async () => {
  const { metrics, alice, bob, visitor, room } = await startMatch();
  await send(visitor, 'joinRoom', { code: room });
  expect(await metrics()).toMatchObject({ rooms: 1, players: 3, matches: 1 });
  await send(visitor, 'leaveRoom', {});
  expect(await metrics()).toMatchObject({ rooms: 1, players: 2, matches: 1 });
  alice.disconnect();
  bob.disconnect();
  await vi.waitFor(async () =>
    expect(await metrics()).toMatchObject({ connections: 1, rooms: 0, players: 0, matches: 0 }),
  );
  await send(visitor, 'joinRoom', { code: room });
  expect(await metrics()).toMatchObject({ rooms: 1, players: 1, matches: 1 });
});

test('errors during a match have its id', async () => {
  const ping = () => {
    throw new Error('broken handler');
  };
  const { logged, alice, visitor, room, match } = await startMatch({ handlers: { ping } });
  await send(alice, 'ping', {});
  await send(alice, 'reportError', { error: 'broken page' });
  await send(visitor, 'reportError', { error: 'other page' });
  expect(logged().slice(-3)).toEqual([
    expect.objectContaining({ event: 'message failed', message: 'ping', room, match }),
    { level: 'error', event: 'client error', error: 'broken page', room, match },
    { level: 'error', event: 'client error', error: 'other page' },
  ]);
});

test('an error in a page is logged with the room, but without tokens', async () => {
  const { url, logged, metrics } = await start();
  const alice = open(url);
  // Also from a page that has not said hello.
  expect(await send(alice, 'reportError', { error: 'Error: early' })).toEqual({});
  const { token } = await hello(alice, null);
  const { code: room } = await send(alice, 'createRoom', {});
  const error = `TypeError: "${token}" <script>\n{"level":"info"}`;
  expect(await send(alice, 'reportError', { error })).toEqual({});

  expect(logged().filter(({ level }) => level === 'error')).toEqual([
    { level: 'error', event: 'client error', error: 'Error: early' },
    {
      level: 'error',
      event: 'client error',
      room,
      error: 'TypeError: "[token]" <script>\n{"level":"info"}',
    },
  ]);
  expect(await metrics()).toMatchObject({ errors: { 'client error': 2 } });
});

test.each([
  {},
  { error: '' },
  { error: 7 },
  { error: 'x'.repeat(MAX_REPORT_LENGTH + 1) },
  { error: 'x', level: 'info' },
  JSON.parse('{"error":"x","__proto__":{"room":"BCDFGH"}}'),
])('a malformed report is refused: %j', async (data) => {
  const { url, lines } = await start();
  expect(await send(open(url), 'reportError', data)).toBe('invalid_message');
  expect(lines).toEqual([]);
});

test('a page can report 5 errors at once', async () => {
  const { url, lines } = await start();
  const client = open(url);
  for (let i = 0; i < 8; i++) await send(client, 'reportError', { error: 'x' });
  expect(lines).toHaveLength(5);
});

test('reports are limited per connection and per address', async () => {
  const many = { burst: 1000, perSecond: 1000 };
  const { url, lines } = await start({
    reportLimit: { burst: 2, perSecond: 0 },
    addressLimits: {
      total: 100,
      perAddress: 100,
      connects: many,
      rooms: many,
      passwords: many,
      reports: { burst: 3, perSecond: 0 },
    },
  });
  const report = (client: Client) => send(client, 'reportError', { error: 'x' });
  const [alice, bob] = [open(url), open(url)];
  expect([await report(alice), await report(alice), await report(alice)]).toEqual([
    {},
    {},
    'rate_limited',
  ]);
  expect([await report(bob), await report(bob)]).toEqual([{}, 'rate_limited']);
  expect(lines).toHaveLength(3);
});
