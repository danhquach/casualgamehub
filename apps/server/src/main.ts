import { games } from '@hub/registry/server';
import { createApp } from './app';
import { readConfig } from './config';
import { Log } from './log';
import { attachSockets, type HubServer, type Metrics } from './sockets';

const { port, version, limitAddresses, ...options } = readConfig(process.env);

const log = new Log();
const app = createApp(version, () => hub.metrics());
const hub: HubServer & { metrics(): Metrics } = attachSockets(app, {
  ...options,
  games,
  version,
  log,
  ...(!limitAddresses && { addressLimits: null }),
});
// Node then ends the process. This does not stop it, so the log is the last thing it does.
process.on('uncaughtExceptionMonitor', (error) => log.error('server crashed', { error }));
app.listen(port, () => log.info('server started', { port, version }));
