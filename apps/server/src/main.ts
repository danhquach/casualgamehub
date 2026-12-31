import { DEFAULT_SERVER_PORT } from '@hub/protocol';
import { createApp } from './app';

const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);

createApp().listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
