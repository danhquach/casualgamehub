import { createApp } from './app';
import { readConfig } from './config';
import { attachSockets } from './sockets';

const { port, allowedOrigins } = readConfig(process.env);

const app = createApp();
attachSockets(app, { allowedOrigins });
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
