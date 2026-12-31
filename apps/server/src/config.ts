import { DEFAULT_SERVER_PORT, DEV_VERSION } from '@hub/protocol';

/** `pnpm dev` and `pnpm preview`. */
const LOCAL_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];

export interface Config {
  port: number;
  allowedOrigins: string[];
  /** The commit this server was built from. */
  version: string;
  /** The header in which the hosting proxy puts the client's address, in lower case. */
  clientIpHeader?: string;
  /** Whether to limit how much one address can do. Off for browser tests: they share one. */
  limitAddresses: boolean;
  /** How long players can go on after the server was asked to stop. */
  shutdownMs: number;
}

/** Reads the environment. Throws on a bad value, so a typo stops the deploy instead of locking players out. */
export function readConfig(env: Record<string, string | undefined>): Config {
  return {
    port: env.PORT ? parsePort(env.PORT) : DEFAULT_SERVER_PORT,
    allowedOrigins: env.ALLOWED_ORIGINS ? parseOrigins(env.ALLOWED_ORIGINS) : LOCAL_ORIGINS,
    version: env.RENDER_GIT_COMMIT || DEV_VERSION,
    clientIpHeader: env.CLIENT_IP_HEADER ? parseHeader(env.CLIENT_IP_HEADER) : undefined,
    limitAddresses: env.ADDRESS_LIMITS ? parseSwitch(env.ADDRESS_LIMITS) : true,
    shutdownMs: env.SHUTDOWN_SECONDS ? parseSeconds(env.SHUTDOWN_SECONDS) * 1000 : 0,
  };
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`PORT: "${value}" is not a port number`);
  }
  return port;
}

function parseHeader(value: string): string {
  // Clients can write this one themselves: proxies add to it.
  if (!/^[a-z-]+$/i.test(value) || /^x-forwarded-for$/i.test(value)) {
    throw new Error(`CLIENT_IP_HEADER: "${value}" is not a header that only the proxy sets`);
  }
  return value.toLowerCase();
}

function parseSwitch(value: string): boolean {
  if (value !== 'on' && value !== 'off') {
    throw new Error(`ADDRESS_LIMITS: "${value}" is not "on" or "off"`);
  }
  return value === 'on';
}

function parseSeconds(value: string): number {
  if (!/^\d{1,3}$/.test(value)) {
    throw new Error(`SHUTDOWN_SECONDS: "${value}" is not a number from 0 to 999`);
  }
  return Number(value);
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
