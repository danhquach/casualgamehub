// With its extension, because Node loads this file directly for the Vite and Playwright configs.
export * from './messages.ts';
export * from './name.ts';
export * from './player.ts';
export * from './room.ts';

/** Body of `GET /healthz`. */
export interface Health {
  status: 'ok';
}

export const HEALTH_PATH = '/healthz';
export const DEFAULT_SERVER_PORT = 3001;
export const SOCKET_PATH = '/socket.io';
