import type { SeatId } from '@hub/game-sdk';
import { z } from 'zod';

/** What the rules and the screen share. */

export const TEAMS = ['sun', 'moon'] as const;
export type Team = (typeof TEAMS)[number];
export type Role = 'spymaster' | 'guesser';
/** What is behind a card: an agent of a team, nobody special, or the end of the match. */
export type Kind = Team | 'neutral' | 'assassin';

export const CARD_COUNT = 25;
export const MAX_CLUE_LENGTH = 20;
export const MAX_CLUE_NUMBER = 9;
/** A team that lets this many turns in a row pass without a guess loses. */
export const MAX_MISSED_TURNS = 3;

/**
 * One word: letters, with single dashes or apostrophes between them. Only plain letters, so nothing
 * invisible or look-alike gets through. The backslash is for the `pattern` of an input field.
 */
export const CLUE_PATTERN = "[A-Za-z]+(?:[\\-'’][A-Za-z]+)*";

const team = z.enum(TEAMS);
export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('join'), team, role: z.enum(['spymaster', 'guesser']) }),
  z.strictObject({ type: z.literal('start') }),
  z.strictObject({
    type: z.literal('clue'),
    word: z.string().max(MAX_CLUE_LENGTH).regex(new RegExp(`^${CLUE_PATTERN}$`)),
    number: z.int().min(1).max(MAX_CLUE_NUMBER),
  }),
  z.strictObject({ type: z.literal('guess'), card: z.int().min(0).max(CARD_COUNT - 1) }),
  z.strictObject({ type: z.literal('pass') }),
  z.strictObject({ type: z.literal('take-over') }),
]);
export type Action = z.infer<typeof actionSchema>;

export interface Player {
  seat: SeatId;
  /** Null until chosen. */
  team: Team | null;
  role: Role;
  online: boolean;
}

export interface Clue {
  team: Team;
  word: string;
  number: number;
  /** The cards that were guessed, in order. */
  guesses: number[];
}

/** What a player or spectator may know. */
export interface View {
  phase: 'setup' | 'clue' | 'guess' | 'over';
  /** Everyone who has not left. */
  players: Player[];
  /** Empty during the setup. `kind` is null for who may not know it. */
  cards: { word: string; revealed: boolean; kind: Kind | null }[];
  /** How many agents each team still has to find. */
  remaining: Record<Team, number>;
  /** Whose turn it is, or null when nobody has one. */
  turn: Team | null;
  /** Oldest first. During the guesses, the last one is the current one. */
  clues: Clue[];
  /** During the guesses, how many more the team may make. */
  guessesLeft: number;
  /** Turns in a row without a guess. */
  missed: Record<Team, number>;
  endsAt: number | null;
  /** Null for a match without a winner. */
  winner: Team | null;
  /** Why the match is over. */
  end: 'agents' | 'assassin' | 'left' | 'too-slow' | 'too-few' | null;
}

export const otherTeam = (one: Team): Team => (one === 'sun' ? 'moon' : 'sun');

export function spymasterOf(players: readonly Player[], of: Team): Player | undefined {
  return players.find(({ team, role }) => team === of && role === 'spymaster');
}

/** Why the match cannot start yet, or null. Who is offline without a team gets one at the start. */
export function startProblem(players: readonly Player[]): string | null {
  if (players.some(({ team, online }) => !team && online)) return 'Everyone has to choose a team.';
  if (!TEAMS.every((each) => spymasterOf(players, each))) return 'Each team needs a spymaster.';
  const hasGuesser = (of: Team) =>
    players.some(({ team, role }) => team === of && role === 'guesser');
  return TEAMS.every(hasGuesser) ? null : 'Each team needs a guesser.';
}
