import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import type { Category } from './cards.ts';

/** What the rules and the screen share. */

/** More chips than there are on any table. */
const MAX_CHIPS = 1_000_000;

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('fold') }),
  z.strictObject({ type: z.literal('check') }),
  z.strictObject({ type: z.literal('call') }),
  /** A bet or a raise. `to` is what the player will have bet in this round, not what they add. */
  z.strictObject({ type: z.literal('raise'), to: z.int().min(1).max(MAX_CHIPS) }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Street = 'preflop' | 'flop' | 'turn' | 'river';

/** What the player whose turn it is can do. Folding is always possible. */
export interface Options {
  /** The chips it takes to call. 0 if they can check. */
  call: number;
  /** The smallest and largest `to` of a raise, or null if they cannot raise. */
  raise: { min: number; max: number } | null;
}

export interface Pot {
  amount: number;
  /** Who can win it, and after the hand who did. */
  seats: SeatId[];
}

export interface PlayerView {
  seat: SeatId;
  /** The chips in front of them, without the bet. */
  stack: number;
  /** What they bet in this round. */
  bet: number;
  folded: boolean;
  /** What they did last in this round. */
  did: 'fold' | 'check' | 'call' | 'raise' | 'blind' | null;
  /** Null for who may not see them. */
  cards: readonly [number, number] | null;
  /** What they have with the cards on the table, if their own can be seen. */
  category: Category | null;
}

/** What a player or spectator may know. */
export interface View {
  /** In the order of play. The first is left of the dealer button. */
  players: PlayerView[];
  button: SeatId;
  street: Street;
  board: number[];
  /** Without the bets of this round. Once the hand is over, what was won. */
  pots: Pot[];
  /** Null once the hand is over. */
  turn: SeatId | null;
  options: Options | null;
  endsAt: number | null;
}
