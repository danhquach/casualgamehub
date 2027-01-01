import { seededRng } from '@hub/game-sdk/rng';
import type { SeatId } from '@hub/game-sdk';
import { describe, expect, test } from 'vitest';
import { actionSchema, type Kind, type Player, type View } from '../view';
import { bot, clueFor, fits } from './bot';
import { givesAway, THEMES, words } from './words';

const [ANN, B1, B2, B3]: SeatId[] = ['seat-1', 'seat-2', 'seat-3', 'seat-4'] as const;
const BOTS = [B1!, B2!, B3!];
const ctx = () => ({ now: 0, rng: seededRng('bot') });

const player = (seat: SeatId, team: Player['team'], role: Player['role'] = 'guesser'): Player => ({
  seat,
  team,
  role,
  online: true,
});

const card = (word: string, kind: Kind | null, revealed = false) => ({ word, kind, revealed });

const view = (change: Partial<View>): View => ({
  phase: 'guess',
  players: [],
  cards: [],
  remaining: { sun: 1, moon: 1 },
  turn: 'sun',
  clues: [],
  guessesLeft: 1,
  missed: { sun: 0, moon: 0 },
  endsAt: 1,
  winner: null,
  end: null,
  ...change,
});

test('every word of a theme can be on a card, and every clue can be sent', () => {
  for (const [theme, list] of THEMES) {
    expect(actionSchema.safeParse({ type: 'clue', word: theme, number: 1 }).success).toBe(true);
    for (const word of list) expect(words, theme).toContain(word);
  }
  expect(actionSchema.safeParse({ type: 'clue', word: 'Initial-B', number: 1 }).success).toBe(true);
});

test.each([
  ['animal', 'lion', true],
  ['Animals', 'lion', true],
  ['animal', 'lemon', false],
  ['Initial-L', 'lemon', true],
  ['initial-l', 'apple', false],
  ['constructor', 'lemon', false],
  ['zzz', 'lemon', false],
])('"%s" fits "%s": %s', (clue, word, expected) => {
  expect(fits(clue, word)).toBe(expected);
});

test('a clue is for as many agents as it can, and never fits the assassin if there is a choice', () => {
  const cards = [card('lion', 'sun'), card('tiger', 'sun'), card('lemon', 'moon')];
  expect(clueFor(cards, 'sun', ctx().rng)).toEqual({ word: 'animal', number: 2 });
  const risky = clueFor([...cards, card('zebra', 'assassin')], 'sun', ctx().rng);
  expect(risky).toEqual({ word: 'Initial-T', number: 1 });
});

test('there is always a clue that is allowed', () => {
  for (const word of words) {
    const clue = clueFor([card(word, 'sun')], 'sun', ctx().rng);
    expect(givesAway(clue.word, [card(word, 'sun')]), word).toBe(false);
  }
});

describe('with people', () => {
  const setup = (players: Player[]) => view({ phase: 'setup', turn: null, players });

  test('no bot becomes the spymaster before everyone has chosen', () => {
    const open = setup([player(ANN!, null), player(B1!, 'sun'), player(B2!, 'sun'), player(B3!, 'moon')]);
    for (const seat of BOTS) expect(bot(ctx(), open, seat, BOTS)).toBeNull();
  });

  test('bots fill both teams, whatever the person chooses', () => {
    for (const team of ['sun', 'moon'] as const) {
      for (const role of ['guesser', 'spymaster'] as const) {
        let players = [player(ANN!, null), ...BOTS.map((seat) => player(seat, null))];
        const step = (seat: SeatId) => {
          const action = bot(ctx(), setup(players), seat, BOTS)?.action;
          if (action?.type !== 'join') return;
          const { team, role } = action;
          players = players.map((each) => (each.seat === seat ? { ...each, team, role } : each));
        };
        BOTS.forEach(step);
        players = players.map((each) => (each.seat === ANN ? { ...each, team, role } : each));
        for (let i = 0; i < 5; i++) BOTS.forEach(step);
        for (const side of ['sun', 'moon']) {
          const mates = players.filter((each) => each.team === side);
          expect(mates.map((mate) => mate.role).sort()).toEqual(['guesser', 'spymaster']);
        }
        expect(players[0]).toMatchObject({ team, role });
      }
    }
  });

  test('a bot leaves guessing to a person on its team', () => {
    const clues = [{ team: 'sun', word: 'animal', number: 1, guesses: [] }] as View['clues'];
    const cards = [card('lemon', null), card('lion', null)];
    const sun = [player(B1!, 'sun', 'spymaster'), player(B2!, 'sun')];
    const alone = view({ players: sun, cards, clues });
    expect(bot(ctx(), alone, B2!, BOTS)?.action).toEqual({ type: 'guess', card: 1 });
    const together = view({ players: [...sun, player(ANN!, 'sun')], cards, clues });
    expect(bot(ctx(), together, B2!, BOTS)).toBeNull();
  });
});
