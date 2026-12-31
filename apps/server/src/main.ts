import { games } from '@hub/registry/server';
import { createApp } from './app';
import { readConfig } from './config';
import { attachSockets } from './sockets';

const { port, version, limitAddresses, ...options } = readConfig(process.env);

const app = createApp(version);
attachSockets(app, { ...options, games, version, ...(!limitAddresses && { addressLimits: null }) });
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
