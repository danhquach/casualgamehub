import type { ConfigOf, GameModule, SeatId } from '@hub/game-sdk';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  MAX_MISSED_TURNS,
  type Action,
  type Guess,
  type Participant,
  type View,
} from '../view.ts';

/** Players take turns guessing a number, and hear whether it is higher or lower. */

export const TURN_MS = 30_000;

export interface State {
  highest: number;
  /** Never in a view. */
  secret: number;
  guesses: Guess[];
  /** Everyone still in the match, in the order of play. */
  players: Participant[];
  turn: SeatId;
  /** Counts turns, so each has its own deadline. */
  turnNumber: number;
  endsAt: number;
  winner: SeatId | null;
}

const refuse = (reason: string) => ({ ok: false, reason }) as const;

function nextTurn(state: State, now: number): State {
  const { players, turn, turnNumber } = state;
  const next = players[(players.findIndex(({ seat }) => seat === turn) + 1) % players.length]!;
  return { ...state, turn: next.seat, turnNumber: turnNumber + 1, endsAt: now + TURN_MS };
}

/** Sets how many turns the player whose turn it is has missed. */
function withMissed(state: State, missed: number): State {
  const players = state.players.map((player) =>
    player.seat === state.turn ? { ...player, missed } : player,
  );
  return { ...state, players };
}

/** Takes a player out of the match. The last one left wins. */
function drop(state: State, seat: SeatId, now: number): State {
  const next = seat === state.turn ? nextTurn(state, now) : state;
  const players = state.players.filter((player) => player.seat !== seat);
  return { ...next, players, winner: players.length === 1 ? players[0]!.seat : null };
}

export const game: GameModule<State, Action, View, ConfigOf<typeof manifest>> = {
  manifest,
  actionSchema,

  setup({ now, rng }, seats, { highest }) {
    return {
      highest,
      secret: 1 + rng.int(highest),
      guesses: [],
      players: seats.map((seat) => ({ seat, missed: 0 })),
      turn: seats[0]!,
      turnNumber: 1,
      endsAt: now + TURN_MS,
      winner: null,
    };
  },

  applyAction({ now }, state, seat, { guess }) {
    const { secret, highest, winner, turn } = state;
    if (winner) return refuse('The match is over.');
    if (seat !== turn) return refuse('It is not your turn.');
    if (guess > highest) return refuse('That number is too high.');
    // Also keeps the list, which is sent to everyone, from growing without end.
    if (state.guesses.some(({ number }) => number === guess)) {
      return refuse('That number was already tried.');
    }
    const hint = guess === secret ? 'here' : guess < secret ? 'higher' : 'lower';
    const guesses: Guess[] = [...state.guesses, { by: seat, number: guess, hint }];
    const next = { ...withMissed(state, 0), guesses };
    return { ok: true, state: hint === 'here' ? { ...next, winner: seat } : nextTurn(next, now) };
  },

  onSeatStatus({ now }, state, seat, status) {
    const playing = !state.winner && state.players.some((player) => player.seat === seat);
    return status === 'left' && playing ? drop(state, seat, now) : state;
  },

  deadline({ winner, turnNumber, endsAt }) {
    return winner ? null : { id: `turn-${turnNumber}`, at: endsAt };
  },

  onDeadline({ now }, state) {
    const { players, turn } = state;
    const missed = players.find(({ seat }) => seat === turn)!.missed + 1;
    return missed < MAX_MISSED_TURNS
      ? nextTurn(withMissed(state, missed), now)
      : drop(state, turn, now);
  },

  viewFor({ highest, guesses, players, turn, endsAt, winner }) {
    const over = winner !== null;
    return { highest, guesses, players, turn: over ? null : turn, endsAt: over ? null : endsAt };
  },

  outcome({ winner }) {
    return winner && { winners: [winner] };
  },

  bot({ rng }, { highest, guesses, turn }, seat) {
    if (turn !== seat) return null;
    const low = Math.max(0, ...guesses.flatMap((g) => (g.hint === 'higher' ? g.number : []))) + 1;
    const high =
      Math.min(highest + 1, ...guesses.flatMap((g) => (g.hint === 'lower' ? g.number : []))) - 1;
    return { action: { guess: low + rng.int(high - low + 1) }, waitMs: 1500 + rng.int(1500) };
  },
};
