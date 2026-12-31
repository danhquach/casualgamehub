import { createServer, type Server, type ServerResponse } from 'node:http';
import { HEALTH_PATH, type Health } from '@hub/protocol';

export const METRICS_PATH = '/metrics';

/** `metrics` gives an object to show at `METRICS_PATH`. */
export function createApp(version: string, metrics: () => object): Server {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === HEALTH_PATH) {
      return send(res, { status: 'ok', version } satisfies Health);
    }
    if (req.method === 'GET' && req.url === METRICS_PATH) {
      const memoryMb = Math.round(process.memoryUsage.rss() / 1024 ** 2);
      return send(res, { ...metrics(), memoryMb, uptimeSeconds: Math.floor(process.uptime()) });
    }
    res.writeHead(404).end();
  });
}

function send(res: ServerResponse, body: object): void {
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}
