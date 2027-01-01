import { expect, test } from 'vitest';
import { strengthOf } from './bot';

/** Cards: four suits for each rank, from 2 up. */
const card = (rank: number, suit = 0) => 4 * (rank - 2) + suit;

test('better cards look better', () => {
  const before = (a: number, b: number) =>
    strengthOf({ board: [] }, { cards: [a, b], category: null });
  expect(before(card(14), card(14, 1))).toBeGreaterThan(before(card(5), card(5, 1)));
  expect(before(card(5), card(5, 1))).toBeGreaterThan(before(card(9), card(4, 1)));
  expect(before(card(9), card(8))).toBeGreaterThan(before(card(9), card(8, 1)));
});

test('a pair on the table is worth nothing to one player', () => {
  const cards = [card(9), card(4, 1)] as const;
  const own = { board: [card(9, 2), card(2), card(12)], cards };
  const shared = { board: [card(12, 2), card(2), card(12)], cards };
  const strength = ({ board }: typeof own) => strengthOf({ board }, { cards, category: 'Pair' });
  expect(strength(own)).toBeGreaterThan(strength(shared) + 0.2);
});

test('without cards there is no strength', () => {
  expect(strengthOf({ board: [] }, { cards: null, category: null })).toBe(0);
});
