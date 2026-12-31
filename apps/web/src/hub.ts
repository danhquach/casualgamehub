import {
  clientMessages,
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

export type HubState =
  | { status: 'connecting' | 'offline' }
  /** This player is now in another tab. */
  | { status: 'replaced' }
  | {
      status: 'online';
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
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
    path: SOCKET_PATH,
    transports: ['websocket'],
  });

  let state: HubState = { status: 'connecting' };
  /** The room the player should be in. */
  let wanted: string | null = null;
  /** Counts goTo() changes, so a late answer to an older request can be ignored. */
  let moves = 0;
  let creating = false;

  function set(next: HubState) {
    state = next;
    onChange(next);
  }

  function update(change: { me?: Player; room?: Room | null; problem?: ErrorCode | null }) {
    if (state.status === 'online') set({ ...state, ...change });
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

  function stop() {
    // Without this, a lost connection would reconnect and take the player back.
    socket.disconnect();
    set({ status: 'replaced' });
  }

  async function sayHello() {
    if (!ownsPlayer()) return stop();
    const { token, me } = await request('hello', { token: loadToken() });
    // A newer tab opened meanwhile. Its token must not be overwritten.
    if (!ownsPlayer()) return stop();
    saveToken(token);
    set({ status: 'online', me, room: null, problem: null });
    if (wanted !== null) void join(wanted);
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
    // Without a connection there is nothing to report: the page says it is offline.
    if (socket.connected) {
      update({ problem: error instanceof RequestError ? error.code : 'internal' });
    }
  }

  socket.on('connect', () => {
    sayHello().catch(restart);
  });
  socket.on('connect_error', () => set({ status: 'offline' }));
  socket.on('disconnect', () => set({ status: 'offline' }));
  socket.on('replaced', stop);
  socket.on('room', (data) => {
    const room = serverMessages.room.safeParse(data);
    if (room.success) update({ room: room.data });
    else console.warn('The server sent a room this page does not understand');
  });

  return {
    reconnect() {
      claimPlayer();
      set({ status: 'connecting' });
      socket.connect();
    },
    async rename(name) {
      try {
        update(await request('rename', { name }));
        return true;
      } catch {
        return false;
      }
    },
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
      if (state.status === 'online' && wanted !== null && code !== wanted) {
        // A new connection is in no room, so restarting leaves it too.
        request('leaveRoom', {}).catch(restart);
      }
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
