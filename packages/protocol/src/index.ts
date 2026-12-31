/** Body of `GET /healthz`. */
export interface Health {
  status: 'ok';
}

export const HEALTH_PATH = '/healthz';
export const DEFAULT_SERVER_PORT = 3001;
