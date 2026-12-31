import { describe, expect, test } from 'vitest';
import type { Player, View } from '../view';
import { lastGuessText, missedText, roleText, statusText } from './text';

const player = (number: number, team: Player['team'], role: Player['role']): Player => ({
  seat: `seat-${number}`,
  team,
  role,
  online: true,
});
const spymaster = player(1, 'sun', 'spymaster');
const guesser = player(2, 'sun', 'guesser');
const other = player(4, 'moon', 'guesser');

const view: View = {
  phase: 'clue',
  players: [spymaster, guesser, player(3, 'moon', 'spymaster'), other],
  cards: [
    { word: 'boat', revealed: true, kind: 'moon' },
    { word: 'tree', revealed: true, kind: 'neutral' },
    { word: 'moss', revealed: true, kind: 'assassin' },
  ],
  remaining: { sun: 9, moon: 7 },
  turn: 'sun',
  clues: [],
  guessesLeft: 0,
  missed: { sun: 0, moon: 0 },
  endsAt: 1000,
  winner: null,
  end: null,
};
const clue = { team: 'sun', word: 'water', number: 2, guesses: [] as number[] } as const;
const guessing: View = { ...view, phase: 'guess', clues: [{ ...clue }], guessesLeft: 3 };

describe('what happens now', () => {
  test.each([
    ['the spymaster', spymaster, 'Your turn. Give your team a clue.'],
    ['a guesser', guesser, 'Your team is next. Wait for the clue.'],
    ['the other team', other, "Sun's turn. Their spymaster is thinking of a clue."],
    ['a spectator', null, "Sun's turn. Their spymaster is thinking of a clue."],
  ])('before the clue, for %s', (_, me, text) => {
    expect(statusText(view, me)).toBe(text);
  });

  test.each([
    ['the spymaster', spymaster, 'Your team is guessing. The clue is “water”, 2. 3 guesses left.'],
    ['a guesser', guesser, 'Your turn. The clue is “water”, 2. Choose a card, 3 guesses left.'],
    ['the other team', other, 'Sun is guessing. The clue is “water”, 2. 3 guesses left.'],
  ])('during the guesses, for %s', (_, me, text) => {
    expect(statusText(guessing, me)).toBe(text);
  });

  test('without a spymaster', () => {
    const alone = { ...view, players: [guesser, other] };
    expect(statusText(alone, guesser)).toContain('One of you has to take over.');
    expect(statusText(alone, other)).toBe('Sun needs a new spymaster.');
  });

  test('in the setup', () => {
    const setup: View = { ...view, phase: 'setup', turn: null };
    const undecided = player(5, null, 'guesser');
    expect(statusText(setup, spymaster)).toBe('Everyone is ready.');
    const waiting = { ...setup, players: [...setup.players, undecided] };
    expect(statusText(waiting, undecided)).toBe('Choose a team.');
    expect(statusText(waiting, spymaster)).toBe('Everyone has to choose a team.');
  });

  test.each([
    ['agents', 'All agents of Moon are found.'],
    ['assassin', 'Sun found the assassin.'],
    ['left', 'Too few players are left in Sun.'],
    ['too-slow', 'Sun let 3 turns pass.'],
  ] as const)('at the end: %s', (end, text) => {
    expect(statusText({ ...view, phase: 'over', turn: null, winner: 'moon', end }, null)).toBe(text);
  });

  test('at the end without a winner', () => {
    const over: View = { ...view, phase: 'over', turn: null, end: 'too-few' };
    expect(statusText(over, guesser)).toBe('Too few players are left.');
  });
});

test.each([
  [[], ''],
  [[0], 'Sun chose “boat”: an agent of Moon.'],
  [[0, 1], 'Sun chose “tree”: nobody special.'],
  [[2], 'Sun chose “moss”: the assassin.'],
])('the last guess, after %j', (guesses, text) => {
  const next = { ...clue, team: 'moon' as const };
  expect(lastGuessText({ ...view, clues: [{ ...clue, guesses }, next] })).toBe(text);
});

test('missed turns, only for the team that missed them', () => {
  const late = { ...view, missed: { sun: 2, moon: 0 } };
  expect(missedText(late, guesser)).toBe('Your team let 2 turns in a row pass. At 3 in a row you lose.');
  expect(missedText({ ...view, missed: { sun: 1, moon: 0 } }, guesser)).toContain('let 1 turn pass');
  for (const me of [other, null]) expect(missedText(late, me)).toBe('');
  expect(missedText({ ...late, phase: 'over' }, guesser)).toBe('');
});

test('spymasters and guessers are told what they are', () => {
  expect(roleText(spymaster)).toContain('You are the spymaster of Sun.');
  expect(roleText(guesser)).toBe('You are a guesser of Sun.');
  expect(roleText(null)).toBeNull();
});
