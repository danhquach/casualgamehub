import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import type { Category } from './cards.ts';

/** What the rules and the screen share. */

/** After this many missed turns in a row, a player who is online is out, like one who left. */
export const MAX_MISSED_TURNS = 20;

/** More chips than there are on any table. */
const MAX_CHIPS = 1_000_000;

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('fold') }),
  z.strictObject({ type: z.literal('check') }),
  z.strictObject({ type: z.literal('call') }),
  /** A bet or a raise. `to` is what the player will have bet in this round, not what they add. */
  z.strictObject({ type: z.literal('raise'), to: z.int().min(1).max(MAX_CHIPS) }),
  /** From someone who missed turns: they get the full time again. */
  z.strictObject({ type: z.literal('back') }),
]);
export type Action = z.infer<typeof actionSchema>;
/** What a player can do when it is their turn. */
export type Move = Exclude<Action, { type: 'back' }>;

export type Street = 'preflop' | 'flop' | 'turn' | 'river';

/** What the player whose turn it is can do. Folding is always possible. */
export interface Options {
  /** The chips it takes to call. 0 if they can check. */
  call: number;
  /** The smallest and largest `to` of a raise, or null if they cannot raise. */
  raise: { min: number; max: number } | null;
}

export interface Blinds {
  small: number;
  big: number;
}

export interface Pot {
  amount: number;
  /** Who can win it, and after the hand who did. */
  seats: SeatId[];
}

export interface PlayerView {
  seat: SeatId;
  /** Their place in the final standings, or null while they play. */
  place: number | null;
  /** Offline, or missed turns. They only get a short time for each turn. */
  away: boolean;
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
  /** When hands were compared: whether theirs was shown, or stays hidden as it was beaten. */
  showdown: 'shown' | 'beaten' | null;
  /** The five cards that won them a pot, if hands were compared. */
  best: number[] | null;
}

/** The last thing that happened at the table. */
export interface LastMove {
  seat: SeatId;
  did: Move['type'] | 'left';
  /** What they then had bet in the round. */
  bet: number;
}

/** What a player or spectator may know. */
export interface View {
  /** "result" is the break after a hand. */
  phase: 'playing' | 'result' | 'over';
  /** Counts from 1. */
  handNumber: number;
  /** Everyone who was there at the start, in the order around the table. */
  players: PlayerView[];
  /** May be the place of someone who is out. */
  button: SeatId;
  blinds: Blinds;
  /** When they double, from the next hand on. Null if they do not. */
  blindsDoubleAt: number | null;
  street: Street;
  board: number[];
  /** Without the bets of this round. Once the hand is over, what was won. */
  pots: Pot[];
  /** Null at the start of a hand. */
  last: LastMove | null;
  /** Null once the hand is over. */
  turn: SeatId | null;
  options: Options | null;
  /** When the turn or the break ends. */
  endsAt: number | null;
}
