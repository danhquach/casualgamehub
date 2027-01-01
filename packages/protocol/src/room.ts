import { z } from 'zod';
import { chosenGameSchema, matchSchema } from './game.ts';
import { playerSchema } from './player.ts';

/** A player as the others in the room see them. */
export const roomPlayerSchema = playerSchema.extend({
  /** False while they have no connection. Their place is kept for a while. */
  online: z.boolean(),
  /** Gets no seat in the next match. */
  watching: z.boolean(),
  /** Played by the server. Always online, and never the host. */
  bot: z.boolean(),
});

/**
 * No vowels, so codes do not spell words. No 0, O, 1, I or L, and only the letter of
 * 2 Z, 5 S, 6 G and 8 B, so no two characters look alike.
 */
export const ROOM_CODE_ALPHABET = '3479BCDFGHJKMNPQRSTVWXYZ';
export const ROOM_CODE_LENGTH = 6;

/** Enough for the largest game (10) and some spectators. */
export const MAX_ROOM_PLAYERS = 16;

/** Accepts any case, gives upper case. */
export const roomCodeSchema = z
  .string()
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`, 'i'))
  .toUpperCase();

/** What fits in the field. */
export const MAX_PASSWORD_LENGTH = 50;

/**
 * What a player types as the password of a room. Spaces around it are easily added on a phone,
 * and copied text can have invisible characters, so neither counts.
 */
export const roomPasswordSchema = z
  .string()
  // Normalizing can make it up to three times as long.
  .max(3 * MAX_PASSWORD_LENGTH)
  .transform((typed) => typed.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, ''))
  .pipe(z.string().normalize('NFC').trim().min(1));

/** What everyone in a room may know about it. */
export const roomSchema = z.strictObject({
  code: roomCodeSchema,
  /** The player who runs the room. Always one of `players`. */
  hostId: playerSchema.shape.playerId,
  /** Longest in the room first. */
  players: z.array(roomPlayerSchema).max(MAX_ROOM_PLAYERS),
  /** Whether new players have to know a password. */
  locked: z.boolean(),
  /** For the next match. */
  game: chosenGameSchema.nullable(),
  /** The match being played, or the last one until the host chooses a game again. */
  match: matchSchema.nullable(),
});

/** A list has the newest ones, so it stays small. */
export const MAX_OPEN_ROOMS = 50;

/** What everyone may know about a room they are not in. */
export const openRoomSchema = z.strictObject({
  code: roomCodeSchema,
  /** The name of the host. */
  host: playerSchema.shape.name,
  /** How many are online. */
  players: z.int().min(1).max(MAX_ROOM_PLAYERS),
  /** Whether a match is being played, so who joins can only watch it. */
  playing: z.boolean(),
  /** Whether it has a password. */
  locked: z.boolean(),
});

export type OpenRoom = z.infer<typeof openRoomSchema>;
export type RoomPlayer = z.infer<typeof roomPlayerSchema>;
export type Room = z.infer<typeof roomSchema>;
