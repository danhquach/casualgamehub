import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import { CELLS, type Board } from './board.ts';

/** What the rules and the screen share. The numbers are explained in docs/MATCH3_BATTLE.md. */

/** How long the screen shows one step. The next swap has to wait for all steps of a move. */
export const STEP_MS = 450;
/** A swap may come this much early, because the clock of a screen is never exactly right. */
export const EARLY_MS = 150;
export const MAX_SHIELD = 30;

const cell = z.int().min(0).max(CELLS - 1);

export const actionSchema = z.strictObject({ type: z.literal('swap'), from: cell, to: cell });
export type Action = z.infer<typeof actionSchema>;

/** Lines that are cleared together, and what the board is after gems fell down. */
export interface Step {
  cleared: number[];
  board: Board;
}

/** The last swap of a player and everything that followed from it. */
export interface Move {
  /** Counts from 1 for each player. */
  id: number;
  from: number;
  to: number;
  steps: Step[];
  /** Whether the player then got a new board, because there was no swap left. */
  replaced: boolean;
  /** The health and shield it took from the opponent. */
  damage: number;
  blocked: number;
  /** What the player got. */
  health: number;
  shield: number;
  /** How many gems of the opponent it froze. */
  frozen: number;
}

export interface PlayerView {
  seat: SeatId;
  health: number;
  shield: number;
  /** All damage they dealt, without what a shield took. */
  damage: number;
  /** The board now, after all steps of the last move and with ice from the opponent. */
  board: Board;
  /** When they can swap again. */
  readyAt: number;
  move: Move | null;
}

/** Everyone sees everything. There are no secrets: gems are only drawn when they fall. */
export interface View {
  /** In "ready", the boards can be seen but not played yet. */
  phase: 'ready' | 'playing' | 'over';
  players: PlayerView[];
  /** The health at the start, and the most there can be. */
  maxHealth: number;
  /** When the phase ends. Null after the match. */
  endsAt: number | null;
  /** Null while the match runs, and for a draw. */
  winner: SeatId | null;
  /** Why the match ended. "damage" is a time limit with the same health. */
  end: 'health' | 'time' | 'damage' | 'draw' | 'left' | null;
}
