import { setTimeout as sleep } from 'node:timers/promises';
import { serverMessages } from '@hub/protocol';
import { expect, test, vi } from 'vitest';
import { disconnected, hello, open, startServer } from './test-server';

/** A player in a room, and the times the server gave everyone who listened. */
async function start() {
  const { url, io } = await startServer();
  const times: number[] = [];
  const connect = () => {
    const client = open(url);
    client.on('closing', (data) => times.push(serverMessages.closing.parse(data).msLeft));
    return client;
  };
  const player = connect();
  await hello(player, null);
  return { io, times, connect, player };
}

test('without anyone in a room, the server stops at once', async () => {
  const { io, player } = await start();
  // So the page connects again, to the new server.
  const reason = disconnected(player);
  await io.warnAndWait(60_000);
  expect(await reason).toBe('transport close');
});

test('before it stops, the server tells everyone and waits for the rooms', async () => {
  const { io, times, connect, player } = await start();
  await player.emitWithAck('createRoom', {});
  const other = connect();
  await hello(other, null);
  const reason = disconnected(other);
  let ended = false;
  const end = io.warnAndWait(60_000).then(() => (ended = true));
  // Without a room, a player could make one here that ends soon.
  expect(await reason).toBe('transport close');
  await vi.waitFor(() => expect(times).toContain(60_000));
  times.length = 0;

  // Also who comes later, or comes back.
  await hello(connect(), null);
  expect(times).toHaveLength(1);
  expect(times[0]).toBeGreaterThan(50_000);
  expect(times[0]).toBeLessThanOrEqual(60_000);
  expect(await player.emitWithAck('ping', {})).toEqual({ ok: true, data: {} });
  await sleep(600);
  expect(ended).toBe(false);

  await player.emitWithAck('leaveRoom', {});
  await end;
  await vi.waitFor(() => expect(player.connected).toBe(false));
});

test('the server does not wait longer than it may', async () => {
  const { io, player } = await start();
  await player.emitWithAck('createRoom', {});
  await io.warnAndWait(300);
  expect(io.metrics().rooms).toBe(1);
});
