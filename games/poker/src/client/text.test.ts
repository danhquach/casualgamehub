import { expect, test } from 'vitest';
import type { PlayerView, View } from '../view';
import {
  amountOf,
  boardText,
  cardText,
  didText,
  lastText,
  placeText,
  potName,
  potOf,
  presetsOf,
  statusText,
} from './text';

const player = (number: number, change: Partial<PlayerView> = {}): PlayerView => ({
  seat: `seat-${number}`,
  place: null,
  away: false,
  stack: 1000,
  bet: 0,
  folded: false,
  did: null,
  cards: null,
  category: null,
  ...change,
});
const me = player(1, { bet: 20, did: 'blind' });
const view: View = {
  phase: 'playing',
  handNumber: 1,
  players: [me, player(2, { bet: 100 }), player(3, { bet: 40 })],
  button: 'seat-3',
  blinds: { small: 10, big: 20 },
  blindsDoubleAt: null,
  street: 'flop',
  board: [0, 33, 51],
  last: null,
  pots: [{ amount: 60, seats: ['seat-1', 'seat-2', 'seat-3'] }],
  turn: 'seat-1',
  options: { call: 80, raise: { min: 180, max: 1020 } },
  endsAt: 0,
};
const nameOf = (seat: string) => `P${seat.slice(5)}`;

test('cards have a short text and a name', () => {
  expect([0, 33, 34, 51].map((card) => cardText(card).rank)).toEqual(['2', '10', '10', 'A']);
  expect(cardText(51).name).toBe('ace of spades');
  expect(cardText(0).name).toBe('2 of clubs');
});

test('places', () => {
  expect([1, 2, 3, 4, 8].map(placeText)).toEqual([
    '1st place',
    '2nd place',
    '3rd place',
    '4th place',
    '8th place',
  ]);
});

test('pots have a number only if there are several side pots', () => {
  expect([potName(0, 2), potName(1, 2)]).toEqual(['Main pot', 'Side pot']);
  expect([potName(1, 3), potName(2, 3)]).toEqual(['Side pot 1', 'Side pot 2']);
});

test('the pot has the bets of the round, but not twice after the hand', () => {
  expect(potOf(view)).toBe(220);
  expect(potOf({ ...view, turn: null })).toBe(60);
});

test('the presets are always allowed, and a bet of the pot counts the call first', () => {
  // Call 80 to have 100 in, then the 300 that are in the pot.
  expect(presetsOf(view, me).map(({ to }) => to)).toEqual([180, 250, 400, 1020]);
  const short = { ...view, options: { call: 80, raise: { min: 300, max: 300 } } };
  expect(presetsOf(short, me).map(({ to }) => to)).toEqual([300, 300, 300, 300]);
});

const REFUSED = ['', ' ', '179', '1021', '-200', '200.5', '2e2', '0x100', '٢٠٠', 'NaN', '50,5'];
const SEPARATORS = ['1.000', '20,00', '2,00', '1,,000'];
test.each([...REFUSED, ...SEPARATORS, '99999999'])('the amount %j is not allowed', (text) =>
  expect(amountOf(text, { min: 180, max: 1020 })).toBeNull(),
);

test('amounts can be typed the way they are shown', () => {
  for (const text of ['1,000', '1 000', ' 1000 ']) {
    expect(amountOf(text, { min: 180, max: 1020 })).toBe(1000);
  }
});

test('amounts from the smallest to the largest are allowed', () => {
  expect(['180', '500', '1020'].map((text) => amountOf(text, { min: 180, max: 1020 }))).toEqual([
    180, 500, 1020,
  ]);
});

test('what a player did', () => {
  expect(didText(me)).toBe('Blind 20');
  expect(didText(player(1, { did: 'raise', bet: 1500, stack: 0 }))).toBe('Bet 1,500, All in');
  expect(didText(player(1, { did: 'raise', folded: true }))).toBe('Folded');
  // All in since an earlier round.
  expect(didText(player(1, { stack: 0 }))).toBe('All in');
  expect(didText(player(1))).toBe('');
});

test('what happened last, and the cards on the table', () => {
  const last = (did: 'raise' | 'left', number: 1 | 2) =>
    lastText({ ...view, last: { seat: `seat-${number}`, did, bet: 1500 } }, me, nameOf);
  expect(lastText(view, me, nameOf)).toBe('');
  expect(last('raise', 1)).toBe('You bet 1,500.');
  expect(last('left', 1)).toBe('You are out of the game.');
  expect(last('left', 2)).toBe('P2 is out of the game.');
  expect(boardText(view)).toBe('On the table: 2 of clubs, 10 of diamonds, ace of spades.');
  expect(boardText({ ...view, board: [] })).toBe('');
});

test('whose turn it is', () => {
  expect(statusText(view, me, nameOf)).toBe('Your turn. It takes 80 to call.');
  const check = { ...view, options: { call: 0, raise: null } };
  expect(statusText(check, me, nameOf)).toBe('Your turn. You can check.');
  expect(statusText({ ...view, options: null }, view.players[1]!, nameOf)).toBe('Waiting for P1.');
});

test('who won, with what they had only if it was compared', () => {
  const result = (players: PlayerView[], pots: View['pots']) =>
    ({ ...view, phase: 'result', turn: null, options: null, players, pots }) as const;
  const folded = result(
    [player(1, { category: 'Pair' }), player(2, { folded: true })],
    [{ amount: 60, seats: ['seat-1'] }],
  );
  expect(statusText(folded, folded.players[0]!, nameOf)).toBe('You win 60.');
  expect(statusText(folded, null, nameOf)).toBe('P1 wins 60.');

  const players = [
    player(1, { category: 'Flush' }),
    player(2, { category: 'Flush' }),
    player(3, { category: 'Pair' }),
  ];
  const both: View['pots'][number]['seats'] = ['seat-1', 'seat-2'];
  const shared = result(players, [
    { amount: 1000, seats: both },
    { amount: 200, seats: both },
    { amount: 50, seats: ['seat-3'] },
  ]);
  expect(statusText(shared, players[1]!, nameOf)).toBe(
    'P1 and you share 1,200: flush. P3 wins 50: pair.',
  );
});
