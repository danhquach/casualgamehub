import {
  clientMessages,
  errorSchema,
  DEV_VERSION,
  roomCodeSchema,
  serverMessages,
  SOCKET_PATH,
  type Ack,
  type ChosenGame,
  type ClientData,
  type ClientMessage,
  type ClientReply,
  type ClientToServerEvents,
  type ErrorCode,
  type OpenRoom,
  type Player,
  type Room,
  type ServerToClientEvents,
} from '@hub/protocol';
import { io, type Socket } from 'socket.io-client';
import { claimPlayer, ownsPlayer } from './active-tab';
import { sendReportsWith } from './report';
import { loadToken, saveToken } from './token';

/** Set for a deployed page. Without them, the server is at the same address as the page. */
const { VITE_SERVER_URL: serverUrl = '/', VITE_VERSION: version = DEV_VERSION } = import.meta.env;

/** What the player may see of a match. */
export interface MatchView {
  matchId: string;
  version: number;
  /** Only the game knows what is in it. */
  view: unknown;
}

export type ActionResult = { ok: true } | { ok: false; reason: string };

export type HubState =
  /** Not connected yet. Keeps trying. */
  | { status: 'connecting' }
  /** The server is another version than this page, which must be loaded again. */
  | {
      status: 'outdated';
      /** The player was in a room, which is gone. */
      lostRoom: boolean;
    }
  /** This player is now in another tab. */
  | { status: 'replaced' }
  | {
      /** While reconnecting, the rest is what it was when the connection was lost. */
      status: 'online' | 'reconnecting';
      me: Player;
      /** The latest room the server sent. Can be a room the player is just leaving. */
      room: Room | null;
      /** The latest view the server sent. Can be of an earlier match than the one in the room. */
      view: MatchView | null;
      /** Of the game the player looks at. Null until the server has sent them. */
      openRooms: readonly OpenRoom[] | null;
      /** Why the last attempt to create or join a room failed. */
      problem: ErrorCode | null;
      /** When the server stops, on the clock of this device. */
      closesAt: number | null;
    };

export interface Hub {
  /** Takes the player back from another tab. */
  reconnect(): void;
  /** Changes the player's name. False if that failed. */
  rename(name: string): Promise<boolean>;
  /** Makes a room, joins it and gives its code, or null if that failed. */
  createRoom(game: ChosenGame, password?: string): Promise<string | null>;
  /** Joins the room that needs it. Gives what is wrong, or null. */
  enterPassword(password: string): Promise<ErrorCode | null>;
  /** For players who join from now on. Null for none. Host only. False if that failed. */
  setPassword(password: string | null): Promise<boolean>;
  /** Keeps `openRooms` up to date for this game, or for none. */
  watchRooms(gameId: string | null): void;
  /** Adds a bot to the room. Host only. False if that failed. */
  addBot(): Promise<boolean>;
  /** Removes a player from the room for good. Host only. False if that failed. */
  kick(playerId: string): Promise<boolean>;
  /** Chooses the game for the next match, or none. Host only. False if that failed. */
  chooseGame(game: ChosenGame | null): Promise<boolean>;
  /** Host only. False if that failed. */
  startMatch(): Promise<boolean>;
  /** Whether to watch the next matches instead of playing. False if that failed. */
  setWatching(watching: boolean): Promise<boolean>;
  /** Makes a move in the match in the room. */
  act(payload: unknown): Promise<ActionResult>;
  /** The server's clock. */
  now(): number;
  /** Joins the room with this code, or leaves the room for null. Rejoins it after a reconnect. */
  goTo(code: string | null): void;
  close(): void;
}

class RequestError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = code,
  ) {
    super(message);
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
  /** The game whose rooms the player looks at. */
  let watchedGame: string | null = null;
  /** The server may still keep the player's place in a room they left. */
  let leaving = false;
  let leaves = 0;
  /** How far the server's clock is ahead of the one of this device. */
  let clockAhead = 0;
  let closesAt: number | null = null;

  function set(next: HubState) {
    state = next;
    onChange(next);
  }

  function update(change: {
    me?: Player;
    room?: Room | null;
    view?: MatchView | null;
    openRooms?: readonly OpenRoom[] | null;
    problem?: ErrorCode | null;
    closesAt?: number | null;
  }) {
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
    if (!ack.ok) {
      const { code, message } = errorSchema.parse(ack.error);
      throw new RequestError(code, message);
    }
    return clientMessages[name].reply.parse(ack.data) as ClientReply<M>;
  }

  /** Also keeps Socket.IO from connecting again, which would take the player back. */
  function stop(next: HubState) {
    socket.disconnect();
    set(next);
  }

  async function sayHello() {
    if (!ownsPlayer()) return stop({ status: 'replaced' });
    const { token, me } = await request('hello', { token: loadToken() });
    // A newer tab opened meanwhile. Its token must not be overwritten.
    if (!ownsPlayer()) return stop({ status: 'replaced' });
    saveToken(token);
    // Shown until the server sends the room again.
    const { room, view, openRooms } =
      'room' in state ? state : { room: null, view: null, openRooms: null };
    // So the page goes on asking, with what the player has typed.
    const asks = 'problem' in state && state.problem === 'password_needed';
    const problem = asks ? 'password_needed' : null;
    set({ status: 'online', me, room, view, openRooms, problem, closesAt });
    if (leaving) leave();
    if (wanted !== null) void join(wanted);
    if (watchedGame !== null) void watchRooms();
    // After joining, so the log has the room. Nothing to do about a report that fails.
    sendReportsWith((error) => void request('reportError', { error }).catch(() => {}));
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
      if (move === moves) update({ problem: null });
    } catch (error) {
      if (move === moves) fail(error);
    }
  }

  async function watchRooms() {
    // Not connected yet: sayHello() asks.
    if (state.status !== 'online') return;
    const gameId = watchedGame;
    try {
      await request('watchRooms', { gameId });
    } catch {
      // Someone who looks at many games quickly has to wait for the list.
      setTimeout(() => {
        if (gameId === watchedGame && socket.connected) void watchRooms();
      }, 2000);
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
    sendReportsWith(null);
    set('me' in state ? { ...state, status: 'reconnecting' } : { status: 'connecting' });
  }

  socket.on('connect', () => {
    sayHello().catch(restart);
  });
  socket.on('connect_error', disconnected);
  socket.on('disconnect', disconnected);
  socket.on('version', (data) => {
    closesAt = null;
    if (data.version === version) return;
    stop({ status: 'outdated', lostRoom: 'room' in state && state.room !== null });
  });
  socket.on('closing', (data) => {
    const parsed = serverMessages.closing.safeParse(data);
    if (!parsed.success) return;
    closesAt = Date.now() + parsed.data.msLeft;
    update({ closesAt });
  });
  socket.on('replaced', () => stop({ status: 'replaced' }));
  socket.on('room', (data) => {
    const room = serverMessages.room.safeParse(data);
    if (room.success) update({ room: room.data });
    else console.warn('The server sent a room this page does not understand');
  });

  socket.on('openRooms', (data) => {
    const parsed = serverMessages.openRooms.safeParse(data);
    if (!parsed.success) return console.warn('The server sent rooms this page does not understand');
    if (parsed.data.gameId === watchedGame) update({ openRooms: parsed.data.rooms });
  });

  socket.on('view', (data) => {
    const parsed = serverMessages.view.safeParse(data);
    if (!parsed.success || !('view' in state)) return;
    const { now, ...view } = parsed.data;
    clockAhead = now - Date.now();
    const { view: last } = state;
    if (last?.matchId === view.matchId && last.version > view.version) return;
    update({ view });
  });

  socket.on('kicked', ({ code }) => {
    if (code === wanted) update({ room: null, view: null, problem: 'kicked' });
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
    addBot: () => attempt(async () => void (await request('addBot', {}))),
    kick: (playerId) => attempt(async () => void (await request('kickPlayer', { playerId }))),
    chooseGame: (game) => attempt(async () => void (await request('chooseGame', { game }))),
    startMatch: () => attempt(async () => void (await request('startMatch', {}))),
    setWatching: (watching) =>
      attempt(async () => void (await request('setWatching', { watching }))),
    async act(payload) {
      const matchId = 'room' in state ? state.room?.match?.matchId : undefined;
      if (!matchId || state.status !== 'online') return { ok: false, reason: 'Not connected.' };
      try {
        await request('action', { matchId, actionId: crypto.randomUUID(), payload });
        return { ok: true };
      } catch (error) {
        const refused = error instanceof RequestError && error.code === 'refused';
        return { ok: false, reason: refused ? error.message : 'That did not work. Try again.' };
      }
    },
    now: () => Date.now() + clockAhead,
    setPassword: (password) =>
      attempt(async () => void (await request('setPassword', { password }))),
    async enterPassword(password) {
      const move = moves;
      if (wanted === null || state.status !== 'online') return 'internal';
      try {
        await request('joinRoom', { code: wanted, password });
        if (move === moves) update({ problem: null });
        return null;
      } catch (error) {
        const code = error instanceof RequestError ? error.code : 'internal';
        // For anything else, such as a room that is gone, another password does not help.
        if (!['wrong_password', 'rate_limited', 'internal'].includes(code) && move === moves) {
          update({ problem: code });
        }
        return code;
      }
    },
    async createRoom(game, password) {
      if (creating || state.status !== 'online') return null;
      creating = true;
      const move = moves;
      update({ problem: null });
      try {
        const { code } = await request('createRoom', { game, password });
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
    watchRooms(gameId) {
      if (gameId === watchedGame) return;
      watchedGame = gameId;
      if (creating && wanted === null) {
        // The player went to another page instead of waiting for the room.
        moves++;
        leave();
      }
      // A problem belongs to the game where it happened.
      update(wanted === null ? { openRooms: null, problem: null } : { openRooms: null });
      void watchRooms();
    },
    goTo(code) {
      const failed = state.status === 'online' && state.problem !== null;
      if (code === wanted && !failed) return;
      moves++;
      if (wanted !== null && code !== wanted) leave();
      wanted = code;
      update({ room: null, view: null, problem: null });
      if (code !== null) void join(code);
    },
    close() {
      sendReportsWith(null);
      socket.off();
      socket.disconnect();
    },
  };
}
