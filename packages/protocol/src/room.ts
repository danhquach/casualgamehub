import { z } from 'zod';
import { playerSchema } from './player.ts';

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

/** What everyone in a room may know about it. */
export const roomSchema = z.strictObject({
  code: roomCodeSchema,
  /** Longest in the room first. */
  players: z.array(playerSchema).max(MAX_ROOM_PLAYERS),
});

export type Room = z.infer<typeof roomSchema>;
