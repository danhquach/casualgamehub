import type { Server as HttpServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  clientMessages,
  isClientMessage,
  SOCKET_PATH,
  type ClientData,
  type ClientMessage,
  type ClientReply,
  type ClientToServerEvents,
  type ErrorCode,
  type ServerToClientEvents,
} from '@hub/protocol';
import { Server, type DefaultEventsMap, type Socket } from 'socket.io';
import { addressOf } from './address';
import { ADDRESS_LIMITS, AddressLimits, type AddressLimitOptions } from './address-limits';
import { HubError } from './hub-error';
import type { Game } from './match';
import { Identities } from './identities';
import { Log, withoutTokens } from './log';
import { RateLimiter, type RateLimit } from './rate-limiter';
import { Rooms } from './rooms';

interface SocketData {
  /** From `addressOf`. */
  address: string;
}

export type HubServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;
export type HubSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

/** One function per client message. Data is already validated; the return value is the reply. */
export type Handlers = {
  [M in ClientMessage]: (
    socket: HubSocket,
    data: ClientData<M>,
  ) => ClientReply<M> | Promise<ClientReply<M>>;
};

export interface SocketOptions {
  allowedOrigins: readonly string[];
  /** Told to every client, so an outdated page can ask the player to refresh. */
  version: string;
  /** See `Config`. */
  clientIpHeader?: string;
  /** Null for no limits per address. */
  addressLimits?: AddressLimitOptions | null;
  /** Every game players can choose. */
  games?: readonly Game[];
  log?: Log;
  /** How long a player who is offline keeps their place, and a room without players is kept. */
  holdMs?: number;
  /** Replaces some of the handlers, for tests. */
  handlers?: Partial<Handlers>;
  /** Messages over this limit are rejected with `rate_limited`. */
  messageLimit?: RateLimit;
  /** Creating and joining rooms over this limit is rejected with `rate_limited`, so codes cannot be guessed. */
  roomLimit?: RateLimit;
  /** Renames over this limit are rejected with `rate_limited`: each one is sent to the whole room. */
  renameLimit?: RateLimit;
  /** The same for choosing and starting games, and for choosing to watch. */
  setupLimit?: RateLimit;
  /** Errors over this limit are not logged. */
  reportLimit?: RateLimit;
  /** A connection over this limit is closed. Counts every packet, including ones that never become a message. */
  packetLimit?: RateLimit;
}

/** Numbers only, as everyone can see them. */
export interface Metrics {
  connections: number;
  /** With someone online. */
  rooms: number;
  /** Online and in a room. */
  players: number;
  /** Being played. */
  matches: number;
  /** Since the start, by event in the log. */
  errors: Record<string, number>;
}

/** For asking for the open rooms of a game. */
const LIST_LIMIT: RateLimit = { burst: 10, perSecond: 1 };

export const MAX_PAYLOAD_BYTES = 16 * 1024;

type Limits = Required<
  Pick<SocketOptions, 'roomLimit' | 'renameLimit' | 'setupLimit' | 'reportLimit'>
>;

function createHandlers(
  { roomLimit, renameLimit, setupLimit, reportLimit }: Limits,
  addresses: AddressLimits | null,
  identities: Identities,
  rooms: Rooms,
  log: Log,
): Handlers {
  const roomLimiter = limiterPerConnection(roomLimit);
  const renameLimiter = limiterPerConnection(renameLimit);
  const setupLimiter = limiterPerConnection(setupLimit);
  const reportLimiter = limiterPerConnection(reportLimit);
  const listLimiter = limiterPerConnection(LIST_LIMIT);

  function limitRooms(socket: HubSocket) {
    const allowed =
      roomLimiter(socket).take() && (addresses?.takeRoom(socket.data.address) ?? true);
    if (!allowed) throw new HubError('rate_limited');
  }

  /** For every message with a password: so it cannot be guessed, and hashing takes time. */
  function limitPasswords(socket: HubSocket) {
    if (!(addresses?.takePassword(socket.data.address) ?? true)) {
      throw new HubError('rate_limited');
    }
  }

  function limitSetup(socket: HubSocket) {
    if (!setupLimiter(socket).take()) throw new HubError('rate_limited');
  }

  return {
    hello: (socket, { token }) => identities.hello(socket, token),
    rename: (socket, { name }) => {
      if (!renameLimiter(socket).take()) throw new HubError('rate_limited');
      const me = identities.rename(socket, name);
      rooms.update(me);
      return { me };
    },
    createRoom: (socket, { game, password }) => {
      const player = identities.playerOf(socket);
      limitRooms(socket);
      if (password !== undefined) limitPasswords(socket);
      return { code: rooms.create(socket, player, game, password) };
    },
    watchRooms: (socket, { gameId }) => {
      // Looking away always works, and costs nothing.
      if (gameId !== null && !listLimiter(socket).take()) throw new HubError('rate_limited');
      identities.playerOf(socket);
      rooms.watchRooms(socket, gameId);
      return {};
    },
    joinRoom: (socket, { code, password }) => {
      const player = identities.playerOf(socket);
      limitRooms(socket);
      if (password !== undefined) limitPasswords(socket);
      rooms.join(socket, player, code, password);
      return {};
    },
    leaveRoom: (socket) => {
      rooms.leave(identities.playerOf(socket));
      return {};
    },
    addBot: (socket) => {
      limitSetup(socket);
      rooms.addBot(identities.playerOf(socket));
      return {};
    },
    kickPlayer: (socket, { playerId }) => {
      rooms.kick(identities.playerOf(socket), playerId);
      return {};
    },
    setPassword: (socket, { password }) => {
      limitSetup(socket);
      const player = identities.playerOf(socket);
      if (password !== null) limitPasswords(socket);
      rooms.setPassword(player, password);
      return {};
    },
    chooseGame: (socket, { game }) => {
      limitSetup(socket);
      rooms.chooseGame(identities.playerOf(socket), game);
      return {};
    },
    startMatch: (socket) => {
      limitSetup(socket);
      rooms.startMatch(identities.playerOf(socket));
      return {};
    },
    setWatching: (socket, { watching }) => {
      limitSetup(socket);
      rooms.setWatching(identities.playerOf(socket), watching);
      return {};
    },
    action: (socket, action) => {
      rooms.act(identities.playerOf(socket), action);
      return {};
    },
    reportError: (socket, { error }) => {
      const allowed =
        reportLimiter(socket).take() && (addresses?.takeReport(socket.data.address) ?? true);
      if (!allowed) throw new HubError('rate_limited');
      log.error('client error', { ...rooms.idsOf(socket), error: withoutTokens(error) });
      return {};
    },
    ping: () => ({}),
  };
}

/** Per connection, not per socket: a client can leave and rejoin on the same connection. */
function limiterPerConnection(limit: RateLimit): (socket: HubSocket) => RateLimiter {
  const limiters = new WeakMap<HubSocket['conn'], RateLimiter>();
  return ({ conn }) => {
    const limiter = limiters.get(conn) ?? new RateLimiter(limit);
    limiters.set(conn, limiter);
    return limiter;
  };
}

const errorText: Record<ErrorCode, string> = {
  unknown_message: 'Unknown message',
  invalid_message: 'Message data is not valid',
  rate_limited: 'Too many messages, slow down',
  internal: 'Something went wrong on the server',
  no_player: 'Say hello first',
  room_not_found: 'No such room',
  room_full: 'The room is full',
  password_needed: 'The room has a password',
  wrong_password: 'Not the password of the room',
  not_host: 'Only the host can do this',
  kicked: 'The host removed this player from the room',
  player_count: 'The game is not for this many players',
  match_running: 'Not during a match',
  no_match: 'No such match, or it is over',
  not_seated: 'Only players in the match can do this',
  refused: 'Not allowed now',
};

export type Hub = HubServer & {
  metrics(): Metrics;
  /** Before the server stops: tells everyone, and waits until nobody is in a room or time is up. */
  warnAndWait(ms: number): Promise<void>;
};

export function attachSockets(
  http: HttpServer,
  {
    allowedOrigins,
    version,
    clientIpHeader,
    addressLimits = ADDRESS_LIMITS,
    games = [],
    log = new Log(),
    holdMs,
    handlers: overrides,
    messageLimit = { burst: 20, perSecond: 10 },
    roomLimit = { burst: 10, perSecond: 0.5 },
    renameLimit = { burst: 5, perSecond: 0.5 },
    setupLimit = { burst: 10, perSecond: 1 },
    reportLimit = { burst: 5, perSecond: 1 / 60 },
    packetLimit = { burst: 100, perSecond: 50 },
  }: SocketOptions,
): Hub {
  const addresses = addressLimits && new AddressLimits(addressLimits);
  const io: HubServer = new Server(http, {
    path: SOCKET_PATH,
    serveClient: false,
    // No long polling: one connection is one socket, so the limits below cover all its traffic.
    transports: ['websocket'],
    maxHttpBufferSize: MAX_PAYLOAD_BYTES,
    // A connection that dies silently is noticed on both sides within 20 seconds.
    pingInterval: 10_000,
    pingTimeout: 10_000,
    // Browsers do not apply CORS to WebSockets, so the origin is checked here.
    allowRequest: (req, callback) => {
      const { origin } = req.headers;
      if (origin === undefined || !allowedOrigins.includes(origin)) return callback(null, false);
      if (addresses) {
        const address = addressOf(req, clientIpHeader);
        if (!addresses.connect(address)) return callback(null, false);
        req.socket.once('close', () => addresses.disconnect(address));
      }
      callback(null, true);
    },
  });

  // A request with a session id adds a second transport to an existing connection.
  // Engine.IO checks neither its origin nor its packets, and we never need one.
  io.engine.use((req: { _query?: { sid?: unknown } }, _res: unknown, next: (e?: Error) => void) =>
    next(req._query?.sid === undefined ? undefined : new Error('Transport upgrades are off')),
  );

  io.engine.on('connection', (connection) => {
    const limiter = new RateLimiter(packetLimit);
    connection.on('packet', ({ type, data }: { type: string; data?: unknown }) => {
      // No message uses binary data, and its attachments would get around the size limit.
      const binary = type === 'message' && typeof data !== 'string';
      if (binary || !limiter.take()) connection.close(true);
    });
  });

  const rooms = new Rooms(holdMs, undefined, undefined, games, log);
  const handlers = {
    ...createHandlers(
      { roomLimit, renameLimit, setupLimit, reportLimit },
      addresses,
      new Identities(),
      rooms,
      log,
    ),
    ...overrides,
  };
  const messageLimiter = limiterPerConnection(messageLimit);
  const socketOf = new WeakMap<HubSocket['conn'], HubSocket>();

  let closesAt: number | null = null;

  io.on('connection', (socket) => {
    // Our client never asks for a second socket, and Socket.IO would keep both.
    if (socketOf.get(socket.conn)?.connected) return void socket.conn.close(true);
    socketOf.set(socket.conn, socket);

    socket.data.address = addressOf(socket.request, clientIpHeader);
    socket.emit('version', { version });
    if (closesAt) socket.emit('closing', { msLeft: Math.max(0, closesAt - Date.now()) });
    const limiter = messageLimiter(socket);
    // Handles every message itself and never calls next(), so nothing reaches
    // socket.on() listeners without passing these checks.
    socket.use((packet: unknown[]) => {
      // Already queued when the socket left; handlers may rely on "disconnect" still to come.
      if (!socket.connected) return;

      const [name, ...args] = packet;
      // Socket.IO appends this function when the client asked for an acknowledgement.
      const ack = typeof args.at(-1) === 'function' ? (args.pop() as (r: unknown) => void) : null;

      const reject = (code: ErrorCode, message = errorText[code]) => {
        const error = { code, message };
        if (ack) ack({ ok: false, error });
        else socket.emit('rejected', error);
      };

      if (!limiter.take()) return reject('rate_limited');
      if (!isClientMessage(name)) return reject('unknown_message');
      const parsed = clientMessages[name].data.safeParse(args[0]);
      if (!parsed.success || args.length !== 1) return reject('invalid_message');

      run(handlers, socket, name, parsed.data).then(
        (data) => ack?.({ ok: true, data }),
        (error: unknown) => {
          if (error instanceof HubError) return reject(error.code, error.reason);
          log.error('message failed', { ...rooms.idsOf(socket), message: name, error });
          reject('internal');
        },
      );
    });
  });

  return Object.assign(io, {
    metrics: () => ({
      connections: io.engine.clientsCount,
      ...rooms.counts(),
      errors: log.errorCounts(),
    }),
    async warnAndWait(ms: number) {
      closesAt = Date.now() + ms;
      io.emit('closing', { msLeft: ms });
      // Whoever is not in a room goes to the new server. Here, they could make a room that ends soon.
      const connected = [...io.sockets.sockets.values()];
      for (;;) {
        const playing = rooms.sockets();
        for (const socket of connected) if (!playing.has(socket)) socket.conn.close();
        if (playing.size === 0 || Date.now() >= closesAt) return;
        await sleep(500);
      }
    },
  });
}

/** `data` must have passed the schema for `name`. Async, so a throwing handler is always a rejection. */
async function run<M extends ClientMessage>(
  handlers: Handlers,
  socket: HubSocket,
  name: M,
  data: unknown,
): Promise<ClientReply<M>> {
  return handlers[name](socket, data as ClientData<M>);
}
