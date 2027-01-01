import { z } from 'zod';
import type { GameModule, SeatId } from '../game.ts';
import type { ConfigOf, GameManifest } from '../manifest.ts';

/**
 * The smallest game that uses every part of the contract, for tests. Players take turns adding
 * 1 to 3 to a shared total, and whoever reaches the target wins. Each has a secret lucky number,
 * which counts double.
 */

export const manifest = {
  id: 'counter',
  name: 'Counter',
  minPlayers: 2,
  maxPlayers: 4,
  settings: {
    target: {
      label: 'Target',
      options: [
        { value: 10, label: '10' },
        { value: 20, label: '20' },
      ],
      default: 10,
    },
  },
} as const satisfies GameManifest;

export const TURN_MS = 30_000;

const actionSchema = z.strictObject({ add: z.int().min(1).max(3) });
export type Action = z.infer<typeof actionSchema>;

export interface State {
  target: number;
  total: number;
  /** Players still in the match, in the order of play. */
  seats: SeatId[];
  turn: SeatId;
  /** Counts turns, so each has its own deadline. */
  turnNumber: number;
  turnEndsAt: number;
  /** Secret. */
  lucky: Record<SeatId, number>;
  winner: SeatId | null;
}

export interface View {
  target: number;
  total: number;
  turn: SeatId;
  turnEndsAt: number;
  /** The viewer's own. Null for a spectator. */
  lucky: number | null;
}

function nextTurn(state: State, now: number): State {
  const { seats, turn, turnNumber } = state;
  const next = seats[(seats.indexOf(turn) + 1) % seats.length]!;
  return { ...state, turn: next, turnNumber: turnNumber + 1, turnEndsAt: now + TURN_MS };
}

export const game: GameModule<State, Action, View, ConfigOf<typeof manifest>> = {
  manifest,
  actionSchema,

  setup({ now, rng }, seats, { target }) {
    return {
      target,
      total: 0,
      seats: [...seats],
      turn: seats[0]!,
      turnNumber: 1,
      turnEndsAt: now + TURN_MS,
      lucky: Object.fromEntries(seats.map((seat) => [seat, 1 + rng.int(3)])),
      winner: null,
    };
  },

  applyAction({ now }, state, seat, { add }) {
    if (state.winner) return { ok: false, reason: 'The match is over.' };
    if (seat !== state.turn) return { ok: false, reason: 'It is not your turn.' };
    const total = state.total + (add === state.lucky[seat] ? 2 * add : add);
    if (total >= state.target) return { ok: true, state: { ...state, total, winner: seat } };
    return { ok: true, state: nextTurn({ ...state, total }, now) };
  },

  onSeatStatus({ now }, state, seat, status) {
    if (status !== 'left' || state.winner || !state.seats.includes(seat)) return state;
    const next = seat === state.turn ? nextTurn(state, now) : state;
    const seats = state.seats.filter((other) => other !== seat);
    return { ...next, seats, winner: seats.length === 1 ? seats[0]! : null };
  },

  deadline(state) {
    return state.winner ? null : { id: `turn-${state.turnNumber}`, at: state.turnEndsAt };
  },

  onDeadline({ now }, state) {
    return nextTurn(state, now);
  },

  viewFor({ target, total, turn, turnEndsAt, lucky }, viewer) {
    const own = viewer === 'spectator' ? null : (lucky[viewer] ?? null);
    return { target, total, turn, turnEndsAt, lucky: own };
  },

  outcome({ winner }) {
    return winner && { winners: [winner] };
  },

  bot({ rng }, { turn }, seat) {
    return turn === seat ? { action: { add: 1 + rng.int(3) }, waitMs: 20 } : null;
  },
};
