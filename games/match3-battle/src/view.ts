import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';
import { CELLS, type Board, type Kind } from './board.ts';

/** What the rules and the screen share. The numbers are explained in docs/MATCH3_BATTLE.md. */

/** How long the screen shows one step. The next swap has to wait for all steps of a move. */
export const STEP_MS = 450;
/** A swap may come this much early, because the clock of a screen is never exactly right. */
export const EARLY_MS = 150;
/** The charge with which a skill is used. What is left over stays. */
export const FULL_CHARGE = 10;
export const MAX_DEFENCE = 30;

/** How much a group charges the skill of its element. `step` counts from 0. */
export function chargeOf(gems: number, step: number): number {
  const charge = gems === 3 ? 3 : gems === 4 ? 5 : 8 + 3 * (gems - 5);
  return charge + Math.min(step, 3);
}

/** What the skill of each element does. `pierces`: defence does not help against it. */
export const SKILLS: Readonly<Record<Kind, Skill>> = {
  fire: { damage: 16 },
  metal: { damage: 12, pierces: true },
  ice: { damage: 10, freezes: 3 },
  earth: { defence: 12 },
  wood: { health: 12 },
};

interface Skill {
  damage?: number;
  pierces?: boolean;
  /** How many gems of the opponent it freezes. */
  freezes?: number;
  defence?: number;
  health?: number;
}

const cell = z.int().min(0).max(CELLS - 1);

export const actionSchema = z.discriminatedUnion('type', [
  /** Before the start. `ready: false` takes it back. */
  z.strictObject({ type: z.literal('ready'), ready: z.boolean() }),
  z.strictObject({ type: z.literal('swap'), from: cell, to: cell }),
]);
export type Action = z.infer<typeof actionSchema>;
export type Swap = Extract<Action, { type: 'swap' }>;

/** Lines that are cleared together, and what the board is after gems fell down. */
export interface Step {
  cleared: number[];
  board: Board;
}

/** A skill that was used, with what it really did. */
export interface SkillUse {
  kind: Kind;
  /** The health it took from the opponent, and what their defence took instead. */
  damage: number;
  blocked: number;
  /** How many gems of the opponent it froze. */
  frozen: number;
  /** What the player got. */
  defence: number;
  health: number;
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
  /** In the order in which they were used. */
  skills: SkillUse[];
}

export interface PlayerView {
  seat: SeatId;
  /** Whether they want to start. */
  ready: boolean;
  health: number;
  defence: number;
  /** For each element, in the order of `KINDS`. Always less than `FULL_CHARGE`. */
  charge: readonly number[];
  /** All damage they dealt, without what defence took. */
  damage: number;
  /**
   * The board now, after all steps of the last move and with ice from the opponent. Empty until
   * both players are ready.
   */
  board: Board;
  /** When they can swap again. */
  readyAt: number;
  move: Move | null;
}

/** Everyone sees everything. There are no secrets: gems are only drawn when they fall. */
export interface View {
  /**
   * In "waiting", not both players are ready yet. In "ready", the boards can be seen but not played
   * yet.
   */
  phase: 'waiting' | 'ready' | 'playing' | 'over';
  players: PlayerView[];
  /** The health at the start, and the most there can be. */
  maxHealth: number;
  /** When the phase ends. Null while waiting and after the match. */
  endsAt: number | null;
  /** Null while the match runs, and for a draw. */
  winner: SeatId | null;
  /** Why the match ended. "damage" is a time limit with the same health. */
  end: 'health' | 'time' | 'damage' | 'draw' | 'left' | null;
}
