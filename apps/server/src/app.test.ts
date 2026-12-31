import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app';

const app = createApp('abc123');
let url: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

afterAll(() => {
  app.close();
});

test('GET /healthz reports ok', async () => {
  const res = await fetch(`${url}/healthz`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok', version: 'abc123' });
});

test('unknown paths return 404', async () => {
  expect((await fetch(`${url}/nope`)).status).toBe(404);
});
