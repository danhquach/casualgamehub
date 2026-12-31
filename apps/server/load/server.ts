import { games } from '@hub/registry/server';
import { createApp } from '../src/app';
import { Log } from '../src/log';
import { attachSockets } from '../src/sockets';

/** The real server for `run.ts`, in a process of its own to measure. */

const NO_LIMIT = { burst: 1e6, perSecond: 1e6 };

let roomsLeft = 0;
/** Also counts rooms without players, unlike the metrics. */
const log = new Log((line) => {
  const { event } = JSON.parse(line) as { event: string };
  if (event === 'room created') roomsLeft++;
  if (event === 'room deleted') roomsLeft--;
});

const app = createApp('load', () => hub.metrics());
const hub: ReturnType<typeof attachSockets> = attachSockets(app, {
  allowedOrigins: ['http://localhost'],
  version: 'load',
  games,
  log,
  // All players share one address, and use the same connections for many rooms.
  addressLimits: null,
  roomLimit: NO_LIMIT,
  setupLimit: NO_LIMIT,
  // So rooms are deleted while the test runs.
  holdMs: 500,
});
app.listen(0, '127.0.0.1', () => process.send!(app.address()));

/** What the server needs now, without garbage. */
process.on('message', () => {
  globalThis.gc!();
  const { heapUsed, rss } = process.memoryUsage();
  const { user, system } = process.cpuUsage();
  process.send!({ heapUsed, rss, cpuMs: (user + system) / 1000, roomsLeft, ...hub.metrics() });
});
// When the test failed.
process.on('disconnect', () => process.exit());
