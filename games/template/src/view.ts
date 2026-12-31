import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import { manifest } from './manifest.ts';

/** What the rules and the screen share. */

const highest = Math.max(...manifest.settings.highest.options.map(({ value }) => value));

/** The rules check the setting of the match. */
export const actionSchema = z.strictObject({ guess: z.int().min(1).max(highest) });
export type Action = z.infer<typeof actionSchema>;

export interface Guess {
  by: SeatId;
  number: number;
  /** Where the secret number is. */
  hint: 'higher' | 'lower' | 'here';
}

/** A player who misses this many turns in a row is out, so nobody waits for someone who is gone. */
export const MAX_MISSED_TURNS = 3;

export interface Participant {
  seat: SeatId;
  /** Turns in a row without a guess. */
  missed: number;
}

/** What a player or spectator may know. Here, that is the same for everyone. */
export interface View {
  highest: number;
  guesses: Guess[];
  /** Everyone still in the match, in the order of play. */
  players: Participant[];
  /** Null once the match is over. */
  turn: SeatId | null;
  endsAt: number | null;
}
