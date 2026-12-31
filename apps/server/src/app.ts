import { createServer, type Server } from 'node:http';
import { HEALTH_PATH, type Health } from '@hub/protocol';

export function createApp(version: string): Server {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === HEALTH_PATH) {
      const body: Health = { status: 'ok', version };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      return;
    }
    res.writeHead(404).end();
  });
}
