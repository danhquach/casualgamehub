import {
  MAX_MISSED_TURNS,
  otherTeam,
  spymasterOf,
  startProblem,
  type Clue,
  type Kind,
  type Player,
  type Team,
  type View,
} from '../view.ts';

/** With a sign for each, so nobody needs to tell the colours apart. */
export const KIND_TEXT: Readonly<Record<Kind, string>> = {
  sun: '☀\u{fe0e} Sun',
  moon: '☾ Moon',
  neutral: '○ nobody',
  assassin: '✕ assassin',
};

const NAME: Readonly<Record<Team, string>> = { sun: 'Sun', moon: 'Moon' };

const count = (number: number, one: string, more: string) => `${number} ${number === 1 ? one : more}`;

export const clueText = ({ word, number }: Clue) => `“${word}”, ${number}`;

export const remainingText = (number: number) => `${count(number, 'agent', 'agents')} to find`;

/** What the last guess revealed. */
export function lastGuessText({ clues, cards }: View): string {
  const clue = clues.findLast(({ guesses }) => guesses.length > 0);
  if (!clue) return '';
  const { word, kind } = cards[clue.guesses.at(-1)!]!;
  const what =
    kind === 'assassin'
      ? 'the assassin'
      : kind === 'neutral'
        ? 'nobody special'
        : `an agent of ${NAME[kind!]}`;
  return `${NAME[clue.team]} chose “${word}”: ${what}.`;
}

/** What happens now, seen by `me`, who is null for a spectator. */
export function statusText(view: View, me: Player | null): string {
  const { phase, players, turn, clues, guessesLeft } = view;
  if (phase === 'setup') {
    if (me && !me.team) return 'Choose a team.';
    return startProblem(players) ?? 'Everyone is ready.';
  }
  if (!turn) return endText(view);
  const mine = me?.team === turn;
  if (phase === 'guess') {
    const clue = `The clue is ${clueText(clues.at(-1)!)}.`;
    const left = `${count(guessesLeft, 'guess', 'guesses')} left`;
    if (!mine) return `${NAME[turn]} is guessing. ${clue} ${left}.`;
    return me.role === 'guesser'
      ? `Your turn. ${clue} Choose a card, ${left}.`
      : `Your team is guessing. ${clue} ${left}.`;
  }
  if (!spymasterOf(players, turn)) {
    return mine
      ? 'Your team has no spymaster. One of you has to take over.'
      : `${NAME[turn]} needs a new spymaster.`;
  }
  if (!mine) return `${NAME[turn]}'s turn. Their spymaster is thinking of a clue.`;
  return me.role === 'spymaster'
    ? 'Your turn. Give your team a clue.'
    : 'Your team is next. Wait for the clue.';
}

function endText({ winner, end }: View): string {
  if (!winner) return 'Too few players are left.';
  const loser = NAME[otherTeam(winner)];
  if (end === 'agents') return `All agents of ${NAME[winner]} are found.`;
  if (end === 'assassin') return `${loser} found the assassin.`;
  if (end === 'left') return `Too few players are left in ${loser}.`;
  return `${loser} let ${MAX_MISSED_TURNS} turns pass.`;
}

/** Shown to a team that let turns pass, before that loses the match. */
export function missedText({ phase, missed }: View, me: Player | null): string {
  const turns = me?.team && phase !== 'over' ? missed[me.team] : 0;
  if (!turns) return '';
  const text = turns === 1 ? '1 turn' : `${turns} turns in a row`;
  return `Your team let ${text} pass. At ${MAX_MISSED_TURNS} in a row you lose.`;
}

/** Tells a player what they are, or null for a spectator. */
export function roleText(me: Player | null): string | null {
  if (!me?.team) return null;
  return me.role === 'spymaster'
    ? `You are the spymaster of ${NAME[me.team]}. Only spymasters see who is behind the words.`
    : `You are a guesser of ${NAME[me.team]}.`;
}
