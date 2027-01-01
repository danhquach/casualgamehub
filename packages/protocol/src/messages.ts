import { z } from 'zod';
import { chosenGameSchema, matchSchema } from './game.ts';
import { nameSchema } from './name.ts';
import { playerSchema, tokenSchema } from './player.ts';
import {
  MAX_OPEN_ROOMS,
  openRoomSchema,
  roomCodeSchema,
  roomPasswordSchema,
  roomSchema,
} from './room.ts';

/** Of an error with its stack. */
export const MAX_REPORT_LENGTH = 2000;

/**
 * Every message a client can send: `data` is what it sends, `reply` is what a
 * successful acknowledgement carries. Use `z.strictObject`, so unknown keys are rejected.
 */
export const clientMessages = {
  /**
   * The first message on every connection. The token is the one from last time, or null.
   * Any string is accepted: one the server does not know gets a new identity.
   */
  hello: {
    data: z.strictObject({ token: z.string().nullable() }),
    reply: z.strictObject({ token: tokenSchema, me: playerSchema }),
  },
  /** Changes the player's name. Works at any time; everyone in the room is told. */
  rename: {
    data: z.strictObject({ name: nameSchema }),
    reply: z.strictObject({ me: playerSchema }),
  },
  /** Makes a room and joins it. Without a game, the host chooses one in the room. */
  createRoom: {
    data: z.strictObject({
      game: chosenGameSchema.optional(),
      password: roomPasswordSchema.optional(),
    }),
    reply: z.strictObject({ code: roomCodeSchema }),
  },
  /** Asks for the open rooms of a game, now and on every change, or for none. */
  watchRooms: {
    data: z.strictObject({ gameId: chosenGameSchema.shape.id.nullable() }),
    reply: z.strictObject({}),
  },
  /**
   * Joins a room, leaving the one the player was in. Only who has no place in the room needs its
   * password.
   */
  joinRoom: {
    data: z.strictObject({ code: roomCodeSchema, password: roomPasswordSchema.optional() }),
    reply: z.strictObject({}),
  },
  leaveRoom: { data: z.strictObject({}), reply: z.strictObject({}) },
  /** Host only, and not during a match. Adds a bot, which plays the next matches. */
  addBot: { data: z.strictObject({}), reply: z.strictObject({}) },
  /**
   * Host only. Removes a player for good: they cannot join this room again. Bots cannot be removed
   * during a match.
   */
  kickPlayer: {
    data: z.strictObject({ playerId: playerSchema.shape.playerId }),
    reply: z.strictObject({}),
  },
  /** Host only. For players who join from now on; null for no password. */
  setPassword: {
    data: z.strictObject({ password: roomPasswordSchema.nullable() }),
    reply: z.strictObject({}),
  },
  /** Host only, and not during a match. Also closes the results of the last match. */
  chooseGame: {
    data: z.strictObject({ game: chosenGameSchema.nullable() }),
    reply: z.strictObject({}),
  },
  /** Host only. Everyone online who does not want to watch plays the chosen game. */
  startMatch: { data: z.strictObject({}), reply: z.strictObject({}) },
  /** Whether the player only wants to watch the next matches. Does not change a running one. */
  setWatching: { data: z.strictObject({ watching: z.boolean() }), reply: z.strictObject({}) },
  /** A move in a match. The game checks the payload. */
  action: {
    data: z.strictObject({
      matchId: matchSchema.shape.matchId,
      /** New for every action. Sending one twice does it once. */
      actionId: z.uuid(),
      payload: z.unknown(),
    }),
    reply: z.strictObject({}),
  },
  /** An error in the page, for the log of the server. */
  reportError: {
    data: z.strictObject({ error: z.string().min(1).max(MAX_REPORT_LENGTH) }),
    reply: z.strictObject({}),
  },
  ping: { data: z.strictObject({}), reply: z.strictObject({}) },
} satisfies Record<string, { data: z.ZodType; reply: z.ZodType }>;

export const errorSchema = z.strictObject({
  code: z.enum([
    'unknown_message',
    'invalid_message',
    'rate_limited',
    'internal',
    'no_player',
    'room_not_found',
    'room_full',
    'password_needed',
    'wrong_password',
    'not_host',
    'kicked',
    'player_count',
    'match_running',
    'no_match',
    'not_seated',
    'refused',
  ]),
  /**
   * Fixed text. For `refused`, the game's reason to show to the player; otherwise for developers.
   * Never contains anything the client sent.
   */
  message: z.string(),
});

/** Every message the server can send that is not an acknowledgement. */
export const serverMessages = {
  /**
   * The first message on every connection. A client of another version must not send or read
   * anything else, so never change this one. Other keys are allowed for that reason.
   */
  version: z.object({ version: z.string() }),
  /** Sent instead of an acknowledgement when a rejected message did not ask for one. */
  rejected: errorSchema,
  /** The same player connected somewhere else. The server then closes this connection. */
  replaced: z.strictObject({}),
  /** The whole room, sent to everyone in it on every change. A player who joins gets it too. */
  room: roomSchema,
  /** The rooms of the game this player is looking at. The ones that wait for players come first. */
  openRooms: z.strictObject({
    gameId: chosenGameSchema.shape.id,
    rooms: z.array(openRoomSchema).max(MAX_OPEN_ROOMS),
  }),
  /** The match as this player may see it, sent on every change and when they join or come back. */
  view: z.strictObject({
    matchId: matchSchema.shape.matchId,
    /** Goes up with every change. Ignore a view older than the last one. */
    version: z.int().min(0),
    /** The server's clock, in milliseconds since 1970. */
    now: z.int(),
    view: z.unknown(),
  }),
  /** The server stops then, and all rooms with it. A new one starts, or runs already. */
  closing: z.strictObject({ msLeft: z.int().min(0) }),
  /** The host removed this player from the room. */
  kicked: z.strictObject({ code: roomCodeSchema }),
} satisfies Record<string, z.ZodType>;

export type ProtocolError = z.infer<typeof errorSchema>;
export type ErrorCode = ProtocolError['code'];

export type ClientMessage = keyof typeof clientMessages;
export type ClientData<M extends ClientMessage> = z.infer<(typeof clientMessages)[M]['data']>;
export type ClientReply<M extends ClientMessage> = z.infer<(typeof clientMessages)[M]['reply']>;
export type Ack<M extends ClientMessage> =
  | { ok: true; data: ClientReply<M> }
  | { ok: false; error: ProtocolError };

/** Event maps for typing Socket.IO on both sides. */
export type ClientToServerEvents = {
  [M in ClientMessage]: (data: ClientData<M>, ack: (result: Ack<M>) => void) => void;
};
export type ServerToClientEvents = {
  [M in keyof typeof serverMessages]: (data: z.infer<(typeof serverMessages)[M]>) => void;
};

export function isClientMessage(name: unknown): name is ClientMessage {
  // hasOwn, so names like "constructor" are not found on the prototype.
  return typeof name === 'string' && Object.hasOwn(clientMessages, name);
}
