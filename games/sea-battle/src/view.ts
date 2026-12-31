import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import { CELL_COUNT, SHIPS, type Ship } from './fleet.ts';

const cellSchema = z.int().min(0).max(CELL_COUNT - 1);

/** What a player can do. */
export const actionSchema = z.discriminatedUnion('type', [
  /** Sets all ships at once, in the order of `SHIPS`. Final. */
  z.strictObject({
    type: z.literal('place'),
    fleet: z.array(z.strictObject({ cell: cellSchema, vertical: z.boolean() })).length(SHIPS.length),
  }),
  z.strictObject({ type: z.literal('shoot'), cell: cellSchema }),
]);

export type Action = z.infer<typeof actionSchema>;

/** A player who misses this many turns in a row loses, so nobody waits for someone who is gone. */
export const MAX_MISSED_TURNS = 3;

export interface VisibleShip extends Ship {
  /** Which of `SHIPS`. */
  index: number;
  sunk: boolean;
}

/** The water of one player. */
export interface Board {
  /** Whether the ships are in place. */
  ready: boolean;
  /** The shots at it, oldest first. */
  shots: { cell: number; hit: boolean }[];
  /** All of them on the viewer's own board and once the match is over. Otherwise, only sunk ones. */
  ships: VisibleShip[];
  /** Turns in a row that this player let pass. `MAX_MISSED_TURNS` lose the match. */
  missed: number;
}

export interface View {
  phase: 'placing' | 'playing' | 'over';
  boards: Record<SeatId, Board>;
  /** Who shoots next. Null unless playing. */
  turn: SeatId | null;
  /** When the time to place or shoot is up. Null once the match is over. */
  endsAt: number | null;
  /** The last shot. */
  lastShot: { by: SeatId; cell: number; hit: boolean; sunkShip: number | null } | null;
  winner: SeatId | null;
  /** How the match ended. */
  end: 'sunk' | 'left' | 'too-slow' | null;
}
