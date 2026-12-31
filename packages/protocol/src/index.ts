// With its extension, because Node loads this file directly for the Vite and Playwright configs.
export * from './game.ts';
export * from './messages.ts';
export * from './name.ts';
export * from './player.ts';
export * from './room.ts';

/** Body of `GET /healthz`. */
export interface Health {
  status: 'ok';
  /** The commit the server was built from, or `DEV_VERSION`. */
  version: string;
}

/** The version of a client or server that was not deployed. */
export const DEV_VERSION = 'dev';

export const HEALTH_PATH = '/healthz';
export const DEFAULT_SERVER_PORT = 3001;
export const SOCKET_PATH = '/socket.io';
