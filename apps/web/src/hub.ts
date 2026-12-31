import {
  clientMessages,
  DEV_VERSION,
  roomCodeSchema,
  serverMessages,
  SOCKET_PATH,
  type Ack,
  type ClientData,
  type ClientMessage,
  type ClientReply,
  type ClientToServerEvents,
  type ErrorCode,
  type Player,
  type Room,
  type ServerToClientEvents,
} from '@hub/protocol';
import { io, type Socket } from 'socket.io-client';
import { claimPlayer, ownsPlayer } from './active-tab';
import { loadToken, saveToken } from './token';

/** Set for a deployed page. Without them, the server is at the same address as the page. */
const { VITE_SERVER_URL: serverUrl = '/', VITE_VERSION: version = DEV_VERSION } = import.meta.env;

export type HubState =
  /** Not connected yet. Keeps trying. */
  | { status: 'connecting' }
  /** The server is another version than this page, which must be loaded again. */
  | { status: 'outdated' }
  /** This player is now in another tab. */
  | { status: 'replaced' }
  | {
      /** While reconnecting, the rest is what it was when the connection was lost. */
      status: 'online' | 'reconnecting';
      me: Player;
      /** The latest room the server sent. Can be a room the player is just leaving. */
      room: Room | null;
      /** Why the last attempt to create or join a room failed. */
      problem: ErrorCode | null;
    };

export interface Hub {
  /** Takes the player back from another tab. */
  reconnect(): void;
  /** Changes the player's name. False if that failed. */
  rename(name: string): Promise<boolean>;
  /** Makes a room, joins it and gives its code, or null if that failed. */
  createRoom(): Promise<string | null>;
  /** Removes a player from the room for good. Host only. False if that failed. */
  kick(playerId: string): Promise<boolean>;
  /** Joins the room with this code, or leaves the room for null. Rejoins it after a reconnect. */
  goTo(code: string | null): void;
  close(): void;
}

class RequestError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

export function connectToHub(onChange: (state: HubState) => void): Hub {
  claimPlayer();
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(serverUrl, {
    // For each try. A server that wakes up may leave the first ones without an answer.
    timeout: 10_000,
    path: SOCKET_PATH,
    transports: ['websocket'],
  });

  let state: HubState = { status: 'connecting' };
  /** The room the player should be in. */
  let wanted: string | null = null;
  /** Counts goTo() changes, so a late answer to an older request can be ignored. */
  let moves = 0;
  let creating = false;
  /** The server may still keep the player's place in a room they left. */
  let leaving = false;
  let leaves = 0;

  function set(next: HubState) {
    state = next;
    onChange(next);
  }

  function update(change: { me?: Player; room?: Room | null; problem?: ErrorCode | null }) {
    if ('me' in state) set({ ...state, ...change });
  }

  async function request<M extends ClientMessage>(
    name: M,
    data: ClientData<M>,
  ): Promise<ClientReply<M>> {
    // Socket.IO's types cannot follow the link between name and data.
    const send = socket.timeout(10_000) as unknown as {
      emitWithAck(name: M, data: ClientData<M>): Promise<Ack<M>>;
    };
    const ack = await send.emitWithAck(name, data);
    if (!ack.ok) throw new RequestError(ack.error.code);
    return clientMessages[name].reply.parse(ack.data) as ClientReply<M>;
  }

  /** Also keeps Socket.IO from connecting again, which would take the player back. */
  function stop(status: 'replaced' | 'outdated') {
    socket.disconnect();
    set({ status });
  }

  async function sayHello() {
    if (!ownsPlayer()) return stop('replaced');
    const { token, me } = await request('hello', { token: loadToken() });
    // A newer tab opened meanwhile. Its token must not be overwritten.
    if (!ownsPlayer()) return stop('replaced');
    saveToken(token);
    // Shown until the server sends the room again.
    const room = 'room' in state ? state.room : null;
    set({ status: 'online', me, room, problem: null });
    if (leaving) leave();
    if (wanted !== null) void join(wanted);
  }

  function leave() {
    leaving = true;
    const latest = ++leaves;
    // Not connected: sayHello() leaves.
    if (state.status !== 'online') return;
    request('leaveRoom', {}).then(() => {
      if (latest === leaves) leaving = false;
    }, restart);
  }

  async function join(code: string) {
    // Not connected yet: sayHello() joins.
    if (state.status !== 'online') return;
    const move = moves;
    try {
      const parsed = roomCodeSchema.safeParse(code);
      if (!parsed.success) throw new RequestError('room_not_found');
      await request('joinRoom', { code: parsed.data });
    } catch (error) {
      if (move === moves) fail(error);
    }
  }

  /** Starts over on a new connection, which Socket.IO opens by itself. */
  function restart() {
    if (!socket.connected) return;
    console.warn('The server did not answer as expected, connecting again');
    socket.io.engine.close();
  }

  function fail(error: unknown) {
    // Without a connection there is nothing to report: the page says it is reconnecting.
    if (socket.connected) {
      update({ problem: error instanceof RequestError ? error.code : 'internal' });
    }
  }

  function disconnected() {
    set('me' in state ? { ...state, status: 'reconnecting' } : { status: 'connecting' });
  }

  socket.on('connect', () => {
    sayHello().catch(restart);
  });
  socket.on('connect_error', disconnected);
  socket.on('disconnect', disconnected);
  socket.on('version', (data) => {
    if (data.version !== version) stop('outdated');
  });
  socket.on('replaced', () => stop('replaced'));
  socket.on('room', (data) => {
    const room = serverMessages.room.safeParse(data);
    if (room.success) update({ room: room.data });
    else console.warn('The server sent a room this page does not understand');
  });

  socket.on('kicked', ({ code }) => {
    if (code === wanted) update({ room: null, problem: 'kicked' });
  });

  /** For requests that only succeed or fail. The change itself comes in a message or the reply. */
  async function attempt(work: () => Promise<void>): Promise<boolean> {
    if (state.status !== 'online') return false;
    try {
      await work();
      return true;
    } catch {
      return false;
    }
  }

  return {
    reconnect() {
      claimPlayer();
      set({ status: 'connecting' });
      socket.connect();
    },
    rename: (name) => attempt(async () => update(await request('rename', { name }))),
    kick: (playerId) => attempt(async () => void (await request('kickPlayer', { playerId }))),
    async createRoom() {
      if (creating || state.status !== 'online') return null;
      creating = true;
      const move = moves;
      update({ problem: null });
      try {
        const { code } = await request('createRoom', {});
        // The player went somewhere else meanwhile, and the server followed.
        if (move !== moves) return null;
        wanted = code;
        return code;
      } catch (error) {
        if (move === moves) fail(error);
        return null;
      } finally {
        creating = false;
      }
    },
    goTo(code) {
      const failed = state.status === 'online' && state.problem !== null;
      if (code === wanted && !failed) return;
      moves++;
      if (wanted !== null && code !== wanted) leave();
      wanted = code;
      update({ room: null, problem: null });
      if (code !== null) void join(code);
    },
    close() {
      socket.off();
      socket.disconnect();
    },
  };
}
