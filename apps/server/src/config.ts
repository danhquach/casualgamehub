import { DEFAULT_SERVER_PORT } from '@hub/protocol';

/** `pnpm dev` and `pnpm preview`. */
const LOCAL_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];

export interface Config {
  port: number;
  allowedOrigins: string[];
}

/** Reads the environment. Throws on a bad value, so a typo stops the deploy instead of locking players out. */
export function readConfig(env: Record<string, string | undefined>): Config {
  return {
    port: env.PORT ? parsePort(env.PORT) : DEFAULT_SERVER_PORT,
    allowedOrigins: env.ALLOWED_ORIGINS ? parseOrigins(env.ALLOWED_ORIGINS) : LOCAL_ORIGINS,
  };
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`PORT: "${value}" is not a port number`);
  }
  return port;
}

function parseOrigins(list: string): string[] {
  return list.split(',').map((entry) => {
    const origin = entry.trim();
    // Must be exactly what a browser sends: no path, trailing slash or wildcard.
    if (!/^https?:/.test(origin) || !URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(`ALLOWED_ORIGINS: "${origin}" is not an origin like https://example.com`);
    }
    return origin;
  });
}
