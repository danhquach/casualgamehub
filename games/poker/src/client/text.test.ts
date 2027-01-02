import { expect, test } from 'vitest';
import type { PlayerView, View } from '../view';
import {
  amountOf,
  beatenText,
  boardText,
  callOf,
  cardText,
  didText,
  endedByCards,
  lastText,
  placeText,
  potName,
  potOf,
  presetsOf,
  questionOf,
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
  showdown: null,
  best: null,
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
  expect(presetsOf(view, me, { min: 180, max: 1020 }).map(({ to }) => to)).toEqual([180, 250, 400, 1020]);
  expect(presetsOf(view, me, { min: 300, max: 300 }).map(({ to }) => to)).toEqual([300, 300, 300, 300]);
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

test('what it takes to call is known before the turn, and is the same then', () => {
  expect(callOf(view, me)).toBe(80);
  expect(callOf({ ...view, turn: 'seat-2' }, me)).toBe(80);
  expect(callOf(view, { ...me, stack: 50 })).toBe(50);
  expect(callOf(view, { ...me, folded: true })).toBe(0);
  expect(callOf({ ...view, turn: null }, me)).toBe(0);
  // The big blind had only 5 chips.
  const short: View = { ...view, street: 'preflop', players: [me, player(2, { bet: 5 })] };
  expect(callOf(short, { ...me, bet: 0 })).toBe(20);
});

test('only a fold that is free and going all in have to be confirmed', () => {
  const raise = { min: 180, max: 1020 };
  const ask = (move: Parameters<typeof questionOf>[0], call: number, stack = 1000) =>
    questionOf(move, { call, raise }, player(1, { stack }))?.text ?? null;
  expect(ask({ type: 'fold' }, 0)).toBe('You can check for free. Fold anyway?');
  expect(ask({ type: 'fold' }, 80)).toBeNull();
  expect(ask({ type: 'check' }, 0)).toBeNull();
  expect(ask({ type: 'call' }, 80)).toBeNull();
  expect(ask({ type: 'call' }, 80, 80)).toBe('Go all in with 80?');
  expect(ask({ type: 'raise', to: 1019 }, 80)).toBeNull();
  expect(ask({ type: 'raise', to: 1020 }, 80)).toBe('Go all in with 1,000?');
});

test('a beaten hand that stays hidden says so, also to its player', () => {
  const beaten = player(2, { showdown: 'beaten' });
  expect(beatenText(beaten, 'seat-1')).toBe('Beaten, cards not shown');
  expect(beatenText(beaten, 'seat-2')).toBe('Beaten, cards not shown to others');
  expect(beatenText(player(2, { showdown: 'shown' }), null)).toBe('');
  expect(beatenText(player(2), null)).toBe('');
});

test('the result names a hand only if it ended the match', () => {
  const showdown = 'shown';
  const won = player(1, { place: 1, showdown });
  const lost = player(2, { place: 2, showdown });
  const over: View = {
    ...view,
    phase: 'over',
    turn: null,
    options: null,
    players: [won, lost],
    pots: [{ amount: 400, seats: ['seat-1'] }],
  };
  const left = { seat: 'seat-2', did: 'left', bet: 0 } as const;
  expect(endedByCards({ ...over, last: { ...left, did: 'call' } })).toBe(true);
  expect(endedByCards({ ...over, phase: 'result' })).toBe(false);
  // Everyone else folded.
  const alone = [player(1, { place: 1 }), player(2, { place: 2, folded: true })];
  expect(endedByCards({ ...over, players: alone })).toBe(false);
  // Someone left in the break after a hand that they or the winner won.
  expect(endedByCards({ ...over, last: left })).toBe(false);
  expect(endedByCards({ ...over, pots: [{ amount: 400, seats: ['seat-2'] }] })).toBe(false);
  // Someone left during the hand, and then the cards decided.
  const three = [won, player(2, { place: 3, folded: true }), player(3, { place: 2, showdown })];
  expect(endedByCards({ ...over, players: three, last: left })).toBe(true);
});

test('who won, with what they had only if it was compared', () => {
  const result = (players: PlayerView[], pots: View['pots']) =>
    ({ ...view, phase: 'result', turn: null, options: null, players, pots }) as const;
  const folded = result(
    [player(1, { category: 'Pair' }), player(2, { folded: true })],
    [{ amount: 60, seats: ['seat-1'] }],
  );
  expect(statusText(folded, folded.players[0]!, nameOf)).toBe('You won 60. Everyone else folded.');
  expect(statusText(folded, null, nameOf)).toBe('P1 won 60. Everyone else folded.');

  const showdown = 'shown';
  const alone = result(
    [player(1, { category: 'Full house', showdown }), player(2, { showdown: 'beaten' })],
    [{ amount: 400, seats: ['seat-1'] }],
  );
  expect(statusText(alone, null, nameOf)).toBe('P1 won 400 with a full house.');

  const players = [
    player(1, { category: 'Flush', showdown }),
    player(2, { category: 'Flush', showdown }),
    player(3, { category: 'Pair', showdown }),
  ];
  const both: View['pots'][number]['seats'] = ['seat-1', 'seat-2'];
  const shared = result(players, [
    { amount: 1000, seats: both },
    { amount: 200, seats: both },
    { amount: 50, seats: ['seat-3'] },
  ]);
  expect(statusText(shared, players[1]!, nameOf)).toBe(
    'P1 and you shared 1,200 with a flush. P3 won 50 with a pair.',
  );
});
