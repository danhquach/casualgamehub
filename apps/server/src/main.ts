import { games } from '@hub/registry/server';
import { createApp } from './app';
import { readConfig } from './config';
import { Log } from './log';
import { attachSockets, type Hub } from './sockets';

const { port, version, limitAddresses, shutdownMs, ...options } = readConfig(process.env);

const log = new Log();
const app = createApp(version, () => hub.metrics());
const hub: Hub = attachSockets(app, {
  ...options,
  games,
  version,
  log,
  ...(!limitAddresses && { addressLimits: null }),
});
// Node then ends the process. This does not stop it, so the log is the last thing it does.
process.on('uncaughtExceptionMonitor', (error) => log.error('server crashed', { error }));
app.listen(port, () => log.info('server started', { port, version }));

process.once('SIGTERM', () => {
  log.info('server stopping', { ...hub.metrics() });
  // Ending the process cuts the connections, so pages connect again. After io.close() they do not.
  void hub.warnAndWait(shutdownMs).then(() => process.exit(0));
});
