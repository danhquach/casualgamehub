import type { SeatId } from '@hub/game-sdk';
import { expect, test } from 'vitest';
import type { PlayerView, View } from '../view';
import { chipsMoved, stepOf, stepsToTurn } from './motion';

const seat = (number: number): SeatId => `seat-${number}`;
const player = (number: number, bet: number): PlayerView => ({
  seat: seat(number),
  place: null,
  away: false,
  stack: 900,
  bet,
  folded: false,
  did: null,
  cards: null,
  category: null, showdown: null, best: null,
});
const view = (change: Partial<View>): View => ({
  phase: 'playing',
  handNumber: 4,
  players: [player(1, 20), player(2, 0), player(3, 0)],
  button: seat(3),
  blinds: { small: 10, big: 20 },
  blindsDoubleAt: null,
  street: 'preflop',
  board: [],
  pots: [],
  last: null,
  turn: seat(1),
  options: null,
  endsAt: 1000,
  ...change,
});

test('nothing moves while bets are made, or when a new hand begins', () => {
  const nothing = { paid: [], won: [] };
  expect(chipsMoved(view({}), view({ turn: seat(2) }))).toEqual(nothing);
  expect(chipsMoved(view({ street: 'river' }), view({ handNumber: 5 }))).toEqual(nothing);
});

test('bets go to the pot after a round, with the one that ended it', () => {
  const last = { seat: seat(2), did: 'call', bet: 20 } as const;
  const players = [1, 2, 3].map((number) => player(number, 0));
  const flop = view({ street: 'flop', players, last });
  expect(chipsMoved(view({}), flop)).toEqual({ paid: [seat(1), seat(2)], won: [] });
  const checked = view({ street: 'turn', players, last: { ...last, did: 'check', bet: 0 } });
  expect(chipsMoved(flop, checked)).toEqual({ paid: [], won: [] });
});

test('the pot goes once to everyone who won a part of it', () => {
  const pots = [
    { amount: 90, seats: [seat(1), seat(2)] },
    { amount: 20, seats: [seat(2)] },
  ];
  const end = view({ phase: 'result', turn: null, pots });
  expect(chipsMoved(view({}), end)).toEqual({ paid: [seat(1)], won: [seat(1), seat(2)] });
  // Not again when someone comes or goes in the break.
  expect(chipsMoved(end, { ...end })).toEqual({ paid: [], won: [] });
});

test('a hand that the blinds decide still pays its pot', () => {
  const end = view({ handNumber: 5, phase: 'result', turn: null, pots: [{ amount: 30, seats: [seat(2)] }] });
  expect(chipsMoved(view({}), end)).toEqual({ paid: [], won: [seat(2)] });
});

test('cards come in turn, and faster at a full table', () => {
  const steps = (players: number) =>
    [0, 1].flatMap((card) =>
      Array.from({ length: players }, (_, place) => stepOf(card, place, players)),
    );
  expect(steps(2)).toEqual([0, 1, 2, 3]);
  expect(steps(8)).toEqual(Array.from({ length: 16 }, (_, i) => i / 2));
});

test('the pot waits until all cards are turned', () => {
  const end = view({ phase: 'result', turn: null });
  // The others folded.
  expect(stepsToTurn(view({}), end)).toBe(0);
  const board = [0, 1, 2, 3, 4];
  const before = view({ board: [0, 1, 2] });
  expect(stepsToTurn(before, { ...end, board })).toBe(2);
  expect(stepsToTurn(before, { ...end, handNumber: 5, board })).toBe(5);
  // Hands are shown, so every card of a full table can turn.
  const players = end.players.map((each) => ({ ...each, cards: [7, 8] as [number, number] }));
  expect(stepsToTurn(before, { ...end, board, players })).toBeGreaterThanOrEqual(stepOf(1, 7, 8));
});
