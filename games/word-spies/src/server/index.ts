import type { ConfigOf, GameModule, Rng } from '@hub/game-sdk';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  CARD_COUNT,
  MAX_MISSED_TURNS,
  otherTeam,
  spymasterOf,
  startProblem,
  TEAMS,
  type Action,
  type Clue,
  type Kind,
  type Player,
  type Team,
  type View,
} from '../view.ts';
import { words } from './words.ts';

/** Two teams look for their agents behind words. Only the spymasters know where they are. */

export const SETUP_MS = 180_000;
const FIRST_TEAM_AGENTS = 9;
const OTHER_TEAM_AGENTS = 8;

interface Card {
  word: string;
  /** Only for spymasters until it is revealed. */
  kind: Kind;
  revealed: boolean;
}

export interface State {
  turnSeconds: number;
  phase: View['phase'];
  /** Everyone who has not left. */
  players: Player[];
  /** Empty during the setup. */
  cards: Card[];
  turn: Team;
  /** Counts clues and rounds of guesses, so each has its own deadline. */
  turnNumber: number;
  endsAt: number;
  clues: Clue[];
  missed: Record<Team, number>;
  winner: Team | null;
  end: View['end'];
}

type Rules = GameModule<State, Action, View, ConfigOf<typeof manifest>>;

const refuse = (reason: string) => ({ ok: false, reason }) as const;

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

const membersOf = (players: readonly Player[], team: Team) =>
  players.filter((player) => player.team === team);

/** Agents that nobody has found yet. */
const hiddenAgents = ({ cards }: State, team: Team) =>
  cards.filter(({ kind, revealed }) => kind === team && !revealed).length;

function guessesLeft({ phase, clues }: State): number {
  const clue = clues.at(-1);
  return phase === 'guess' && clue ? clue.number + 1 - clue.guesses.length : 0;
}

/** Gives everyone a team, and each team a spymaster and a guesser, but changes as little as it can. */
function fillTeams(players: readonly Player[], rng: Rng): Player[] {
  const filled = players.map((player) => ({ ...player }));
  const inTeam = (team: Team) => filled.filter((player) => player.team === team);
  for (const player of shuffled(filled, rng)) {
    player.team ??= inTeam('sun').length <= inTeam('moon').length ? 'sun' : 'moon';
  }
  for (const team of TEAMS) {
    while (inTeam(team).length < 2) {
      const spare = inTeam(otherTeam(team)).filter(({ role }) => role === 'guesser');
      spare[rng.int(spare.length)]!.team = team;
    }
  }
  for (const team of TEAMS) {
    if (spymasterOf(filled, team)) continue;
    const online = inTeam(team).filter((player) => player.online);
    const candidates = online.length > 0 ? online : inTeam(team);
    candidates[rng.int(candidates.length)]!.role = 'spymaster';
  }
  return filled;
}

function startMatch(state: State, rng: Rng, now: number): State {
  const first = TEAMS[rng.int(2)]!;
  const kinds = Array.from({ length: CARD_COUNT }, (_, i): Kind => {
    if (i === 0) return 'assassin';
    if (i <= FIRST_TEAM_AGENTS) return first;
    return i <= FIRST_TEAM_AGENTS + OTHER_TEAM_AGENTS ? otherTeam(first) : 'neutral';
  });
  const picked = shuffled(words, rng).slice(0, CARD_COUNT);
  const cards = shuffled(kinds, rng).map((kind, i) => ({ word: picked[i]!, kind, revealed: false }));
  return startPhase({ ...state, players: fillTeams(state.players, rng), cards }, 'clue', first, now);
}

function startPhase(state: State, phase: 'clue' | 'guess', turn: Team, now: number): State {
  const endsAt = now + state.turnSeconds * 1000;
  return { ...state, phase, turn, turnNumber: state.turnNumber + 1, endsAt };
}

function finish(state: State, winner: Team | null, end: State['end']): State {
  return { ...state, phase: 'over', winner, end };
}

/** The other team is next, unless this one missed too many turns. */
function missTurn(state: State, now: number): State {
  const { phase, players, turn } = state;
  // Nobody can take over from a spymaster who is offline, so the team does not lose for that. The
  // hub counts someone who stays away as having left.
  if (phase === 'clue' && spymasterOf(players, turn)?.online === false) {
    return startPhase(state, 'clue', otherTeam(turn), now);
  }
  const missed = { ...state.missed, [turn]: state.missed[turn] + 1 };
  const next = { ...state, missed };
  return missed[turn] < MAX_MISSED_TURNS
    ? startPhase(next, 'clue', otherTeam(turn), now)
    : finish(next, otherTeam(turn), 'too-slow');
}

function guess(state: State, index: number, now: number): State {
  const { turn } = state;
  const { kind } = state.cards[index]!;
  const clue = state.clues.at(-1)!;
  const next: State = {
    ...state,
    cards: state.cards.map((card, i) => (i === index ? { ...card, revealed: true } : card)),
    clues: [...state.clues.slice(0, -1), { ...clue, guesses: [...clue.guesses, index] }],
    missed: { ...state.missed, [turn]: 0 },
  };
  if (kind === 'assassin') return finish(next, otherTeam(turn), 'assassin');
  // A team can also win by a wrong guess of the other one.
  const winner = TEAMS.find((team) => hiddenAgents(next, team) === 0);
  if (winner) return finish(next, winner, 'agents');
  return kind === turn && guessesLeft(next) > 0
    ? next
    : startPhase(next, 'clue', otherTeam(turn), now);
}

/** Whether the clue is, contains or is part of a word that is still hidden. */
function givesAway(clue: string, cards: readonly Card[]): boolean {
  const letters = clue.toLowerCase().replace(/[^a-z]/g, '');
  return cards.some(
    ({ word, revealed }) => !revealed && (letters.includes(word) || word.includes(letters)),
  );
}

export const game: Rules = {
  manifest,
  actionSchema,

  setup({ now }, seats, { turnSeconds }) {
    return {
      turnSeconds,
      phase: 'setup',
      players: seats.map((seat) => ({ seat, team: null, role: 'guesser', online: true })),
      cards: [],
      turn: 'sun',
      turnNumber: 0,
      endsAt: now + SETUP_MS,
      clues: [],
      missed: { sun: 0, moon: 0 },
      winner: null,
      end: null,
    };
  },

  applyAction({ now, rng }, state, seat, action) {
    const { phase, players, cards, turn } = state;
    const me = players.find((player) => player.seat === seat);
    if (!me || phase === 'over') return refuse('You cannot do that now.');
    const withMe = (change: Partial<Player>): State => ({
      ...state,
      players: players.map((player) => (player === me ? { ...me, ...change } : player)),
    });

    if (action.type === 'join') {
      if (phase !== 'setup') return refuse('The teams can no longer be changed.');
      const { team, role } = action;
      const next = withMe({ team, role });
      const current = spymasterOf(players, team);
      if (role === 'guesser' || !current || current === me) return { ok: true, state: next };
      if (current.online) return refuse('This team already has a spymaster.');
      // Nobody has seen the key yet, so someone who is offline can become a guesser.
      const swapped = next.players.map((player): Player =>
        player.seat === current.seat ? { ...player, role: 'guesser' } : player,
      );
      return { ok: true, state: { ...next, players: swapped } };
    }
    if (action.type === 'start') {
      if (phase !== 'setup') return refuse('The match has already started.');
      const problem = startProblem(players);
      return problem ? refuse(problem) : { ok: true, state: startMatch(state, rng, now) };
    }
    if (phase === 'setup') return refuse('The match has not started yet.');
    if (action.type === 'take-over') {
      if (spymasterOf(players, me.team!)) return refuse('Your team has a spymaster.');
      const next = withMe({ role: 'spymaster' });
      // The new spymaster gets the full time for a clue.
      const restart = phase === 'clue' && turn === me.team;
      return { ok: true, state: restart ? startPhase(next, 'clue', turn, now) : next };
    }

    if (me.team !== turn) return refuse("It is the other team's turn.");
    if (action.type === 'clue') {
      if (me.role !== 'spymaster') return refuse('Only the spymaster gives clues.');
      if (phase !== 'clue') return refuse('Your team already has a clue.');
      const { word, number } = action;
      if (givesAway(word, cards)) {
        return refuse('A clue cannot contain a hidden word, or be a part of one.');
      }
      const clues = [...state.clues, { team: turn, word, number, guesses: [] }];
      return { ok: true, state: startPhase({ ...state, clues }, 'guess', turn, now) };
    }
    if (me.role !== 'guesser') return refuse('The spymaster cannot guess.');
    if (phase !== 'guess') return refuse('Wait for the clue.');
    if (action.type === 'guess') {
      if (cards[action.card]!.revealed) return refuse('That card is already revealed.');
      return { ok: true, state: guess(state, action.card, now) };
    }
    // This also keeps the list of clues short: every turn reveals a card or counts as missed.
    if (state.clues.at(-1)!.guesses.length === 0) return refuse('Make at least one guess first.');
    return { ok: true, state: startPhase(state, 'clue', otherTeam(turn), now) };
  },

  onSeatStatus(_ctx, state, seat, status) {
    if (state.phase === 'over') return state;
    if (status !== 'left') {
      const online = status === 'online';
      const players = state.players.map((player) =>
        player.seat === seat ? { ...player, online } : player,
      );
      return { ...state, players };
    }
    const players = state.players.filter((player) => player.seat !== seat);
    const next = { ...state, players };
    if (state.phase === 'setup') {
      return players.length < manifest.minPlayers ? finish(next, null, 'too-few') : next;
    }
    // Two are enough: if the spymaster left, one of them can take over.
    const broken = TEAMS.find((team) => membersOf(players, team).length < 2);
    return broken ? finish(next, otherTeam(broken), 'left') : next;
  },

  deadline({ phase, turnNumber, endsAt }) {
    return phase === 'over' ? null : { id: `${phase}-${turnNumber}`, at: endsAt };
  },

  onDeadline({ now, rng }, state) {
    if (state.phase === 'setup') return startMatch(state, rng, now);
    const guessed = state.phase === 'guess' && state.clues.at(-1)!.guesses.length > 0;
    return guessed ? startPhase(state, 'clue', otherTeam(state.turn), now) : missTurn(state, now);
  },

  viewFor(state, viewer) {
    const { phase, players, cards, turn, clues, missed, endsAt, winner, end } = state;
    const over = phase === 'over';
    const knowsKey =
      over || players.some(({ seat, role }) => seat === viewer && role === 'spymaster');
    return {
      phase,
      players,
      cards: cards.map(({ word, revealed, kind }) => ({
        word,
        revealed,
        kind: revealed || knowsKey ? kind : null,
      })),
      remaining: { sun: hiddenAgents(state, 'sun'), moon: hiddenAgents(state, 'moon') },
      turn: over || phase === 'setup' ? null : turn,
      clues,
      guessesLeft: guessesLeft(state),
      missed,
      endsAt: over ? null : endsAt,
      winner,
      end,
    };
  },

  outcome({ phase, players, winner }) {
    if (phase !== 'over') return null;
    return { winners: winner ? membersOf(players, winner).map(({ seat }) => seat) : [] };
  },
};
