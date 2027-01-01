import type { BotMove, GameModule, Rng } from '@hub/game-sdk';
import {
  otherTeam,
  spymasterOf,
  startProblem,
  type Action,
  type Player,
  type Team,
  type View,
} from '../view.ts';
import { givesAway, THEMES } from './words.ts';

/** Bots only know two kinds of clues: a theme, such as "animal", and "Initial-B" for a letter. */

type Bot = GameModule<unknown, Action, View>['bot'];
type Cards = View['cards'];

const MAX_BOT_NUMBER = 3;
const INITIAL = /^initial-([a-z])$/;
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];

export const bot: Bot = ({ rng }, view, seat, bots) => {
  const { phase, players, cards, turn, clues } = view;
  const me = players.find((player) => player.seat === seat);
  if (!me || phase === 'over') return null;
  const think = (action: Action, waitMs: number) => ({ action, waitMs: waitMs + rng.int(waitMs) });
  if (phase === 'setup') return chooseTeam(players, me);

  const team = me.team!;
  const mates = players.filter((player) => player.team === team && player.online);
  const person = mates.some((mate) => mate.role === 'guesser' && !bots.includes(mate.seat));
  if (!spymasterOf(players, team)) return person ? null : think({ type: 'take-over' }, 2000);
  if (turn !== team) return null;
  if (me.role === 'spymaster') {
    return phase === 'clue' ? think({ type: 'clue', ...clueFor(cards, team, rng) }, 4000) : null;
  }
  // People on the team decide.
  if (phase !== 'guess' || person) return null;
  const { word, number, guesses } = clues.at(-1)!;
  const hidden = cards.flatMap(({ revealed }, card) => (revealed ? [] : [card]));
  const fitting = hidden.filter((card) => fits(word, cards[card]!.word));
  if (guesses.length > 0 && (guesses.length >= number || fitting.length === 0)) {
    return think({ type: 'pass' }, 1500);
  }
  const choice = fitting.length > 0 ? fitting : hidden;
  return think({ type: 'guess', card: choice[rng.int(choice.length)]! }, 2500);
};

/** Fills the teams, but lets people choose first. */
function chooseTeam(players: readonly Player[], me: Player): BotMove<Action> | null {
  const sizeOf = (team: Team) => players.filter((player) => player.team === team).length;
  const join = (team: Team, role: Player['role'], waitMs: number) => ({
    action: { type: 'join', team, role } as const,
    waitMs,
  });
  if (!me.team) return join(sizeOf('moon') < sizeOf('sun') ? 'moon' : 'sun', 'guesser', 1000);
  // Who is a spymaster now is known once everyone has chosen.
  if (players.some(({ team, online }) => !team && online)) return null;
  const other = otherTeam(me.team);
  if (sizeOf(other) < 2 && sizeOf(me.team) > 2) return join(other, 'guesser', 1000);
  if (!spymasterOf(players, me.team) && sizeOf(me.team) > 1) {
    return join(me.team, 'spymaster', 2000);
  }
  // So there is time to change something.
  return startProblem(players)
    ? null
    : { action: { type: 'start' }, waitMs: 10_000, givesTime: true };
}

/** Whether a bot takes this word for one that the clue means. */
export function fits(clue: string, word: string): boolean {
  const said = clue.toLowerCase();
  const letter = INITIAL.exec(said)?.[1];
  if (letter) return word.startsWith(letter);
  // Also "animals".
  const theme = THEMES.get(said) ?? THEMES.get(said.replace(/s$/, ''));
  return theme?.has(word) ?? said.replace(/s$/, '') === word;
}

/** The clue that fits the most agents of the team and the fewest other words. */
export function clueFor(cards: Cards, team: Team, rng: Rng): { word: string; number: number } {
  const initials = LETTERS.map((letter) => `Initial-${letter.toUpperCase()}`);
  const all = [...THEMES.keys(), ...initials]
    .filter((word) => !givesAway(word, cards))
    .map((word) => {
      const meant = cards.filter((card) => !card.revealed && fits(word, card.word));
      const own = meant.filter(({ kind }) => kind === team).length;
      const risk = meant.some(({ kind }) => kind === 'assassin') ? 5 : 0;
      return { word, own, score: own - 1.5 * (meant.length - own) - risk };
    })
    // Never empty: there is a letter for every agent.
    .filter(({ own }) => own > 0);
  const top = Math.max(...all.map(({ score }) => score));
  const best = all.filter(({ score }) => score === top);
  const { word, own } = best[rng.int(best.length)]!;
  return { word, number: Math.min(own, MAX_BOT_NUMBER) };
}
