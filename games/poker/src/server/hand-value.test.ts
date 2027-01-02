import { describe, expect, test } from 'vitest';
import { CARD_COUNT, CATEGORIES } from '../cards';
import { bestFive, categoryOf, handValue } from './hand-value';

/** For example "As Td 2c". */
const cards = (text: string) =>
  text.split(' ').map((card) => '23456789TJQKA'.indexOf(card[0]!) * 4 + 'cdhs'.indexOf(card[1]!));
const value = (text: string) => handValue(cards(text));

test('all 2,598,960 hands of five cards have the known categories and number of ties', () => {
  const counts = Array<number>(CATEGORIES.length).fill(0);
  const different = CATEGORIES.map(() => new Set<number>());
  const hand = [0, 0, 0, 0, 0];
  for (hand[0] = 0; hand[0] < CARD_COUNT; hand[0]++)
    for (hand[1] = hand[0] + 1; hand[1] < CARD_COUNT; hand[1]++)
      for (hand[2] = hand[1] + 1; hand[2] < CARD_COUNT; hand[2]++)
        for (hand[3] = hand[2] + 1; hand[3] < CARD_COUNT; hand[3]++)
          for (hand[4] = hand[3] + 1; hand[4] < CARD_COUNT; hand[4]++) {
            const strength = handValue(hand);
            const category = strength >> 20;
            counts[category]!++;
            different[category]!.add(strength);
          }
  const byName = (numbers: number[]) =>
    Object.fromEntries(CATEGORIES.map((name, i) => [name, numbers[i]]));
  expect(byName(counts)).toEqual({
    'High card': 1_302_540,
    Pair: 1_098_240,
    'Two pair': 123_552,
    'Three of a kind': 54_912,
    Straight: 10_200,
    Flush: 5_108,
    'Full house': 3_744,
    'Four of a kind': 624,
    'Straight flush': 40,
  });
  // 7,462 different strengths in all.
  expect(byName(different.map((values) => values.size))).toEqual({
    'High card': 1277,
    Pair: 2860,
    'Two pair': 858,
    'Three of a kind': 858,
    Straight: 10,
    Flush: 1277,
    'Full house': 156,
    'Four of a kind': 156,
    'Straight flush': 10,
  });
});

test('of six or seven cards, the best five count', () => {
  /** Always the same numbers. */
  let seed = 1;
  const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
  for (let round = 0; round < 20_000; round++) {
    // Few ranks or few suits in most rounds, so that strong hands are common.
    const deck = Array.from({ length: CARD_COUNT }, (_, card) => card).filter(
      (card) => round % 3 === 0 || (round % 3 === 1 ? card < 20 : card % 4 < 2),
    );
    const size = 6 + (round % 2);
    const hand = Array.from({ length: size }, () => deck.splice(random(deck.length), 1)[0]!);
    const fives = hand.flatMap((left, i) =>
      size === 6
        ? [hand.filter((card) => card !== left)]
        : hand.slice(i + 1).map((other) => hand.filter((card) => card !== left && card !== other)),
    );
    expect(fives).toHaveLength(size === 6 ? 6 : 21);
    expect(handValue(hand)).toBe(Math.max(...fives.map(handValue)));
  }
});

describe('which hand wins', () => {
  test.each([
    ['any pair over ace high', '2c 2d 3h 4s 5c', 'As Kd Qh Js 9c'],
    ['a flush over a straight', '2c 4c 6c 8c Tc', 'As Kd Qh Js Tc'],
    ['the higher pair', '3c 3d 4h 5s 6c', '2c 2d As Kd Qh'],
    ['the last kicker of a pair', 'Ac Ad Kh Qs 3c', 'Ah As Kd Qc 2c'],
    ['the higher second pair', 'Ac Ad 4h 4s 2c', 'Ah As 3d 3c Kc'],
    ['the kicker of two pair', 'Ac Ad 4h 4s 3c', 'Ah As 4d 4c 2h'],
    ['the kicker of three of a kind', '7c 7d 7h Ks 3c', '7c 7d 7h Ks 2c'],
    ['the kicker of four of a kind', '7c 7d 7h 7s 3c', '7c 7d 7h 7s 2c'],
    ['the higher three of a full house', '3c 3d 3h 2s 2c', '2c 2d 2h As Ac'],
    ['the higher pair of a full house', '3c 3d 3h 4s 4c', '3c 3d 3h 2s 2c'],
    ['the last card of a flush', 'Ac Kc Qc Jc 3c', 'Ad Kd Qd Jd 2d'],
    ['a six-high straight over the ace-low one', '2c 3d 4h 5s 6c', 'Ac 2d 3h 4s 5c'],
    ['a six-high straight flush over the ace-low one', '2c 3c 4c 5c 6c', 'Ad 2d 3d 4d 5d'],
    ['a straight flush over four aces', 'Ad 2d 3d 4d 5d', 'Ac Ad Ah As Kc'],
  ])('%s', (_, better, worse) => {
    expect(value(better)).toBeGreaterThan(value(worse));
  });
});

test.each([
  ['Ac 2d 3h 4s 5c', 'Straight'],
  ['Tc Jd Qh Ks Ac', 'Straight'],
  ['Jc Qd Kh As 2c', 'High card'],
  ['Tc Jc Qc Kc Ac', 'Straight flush'],
  ['Ac 2d 3h 4s 5c Kd Kh', 'Straight'],
  ['3c 3d 3h 5s 5c 5d Ah', 'Full house'],
  ['2c 2d 3h 3s 4c 4d Ah', 'Two pair'],
  // A straight and a flush that are not made of the same cards.
  ['2c 3c 4c 5c 6d 9c Kc', 'Flush'],
])('%s is a %s', (text, category) => {
  expect(categoryOf(value(text))).toBe(category);
});

test('hands that differ only in cards that do not count are an exact tie', () => {
  const same = [
    // The same ranks in other suits.
    ['Ac Kd Qh Js 9c', 'Ad Kc Qs Jh 9d'],
    // The board is the best hand of both.
    ['Tc Jd Qh Ks Ac 2c 3d', 'Tc Jd Qh Ks Ac 9h 9s'],
    // A third pair and a lower kicker do not count.
    ['Ac Ad Kh Ks Qc 2d 2h', 'Ac Ad Kh Ks Qc Jd 3h'],
    ['2c 2d Ah Ks Qc 4d 3h', '2h 2s Ah Ks Qc 6d 5h'],
    // More than five cards of a suit.
    ['Ac Kc Qc 9c 8c 3c 2d', 'Ac Kc Qc 9c 8c 7c 2d'],
  ];
  for (const [one, other] of same) expect(value(one!)).toBe(value(other!));
});

test.each([
  ['the pair and the highest others', 'As 9d 4c 7h 2d Ac Kd', 'As 9d 7h Ac Kd'],
  ['the flush and not the pair', '2h 5h 9h Kh Kc Ks 7h', '2h 5h 9h Kh 7h'],
  ['an ace below the 2', 'Ac 2d 3h 4s 5c Kd Kh', 'Ac 2d 3h 4s 5c'],
  ['the first ones of equal cards', 'Ts Js Qd Kh Ac Ad 2c', 'Ts Js Qd Kh Ac'],
])('the best five are %s', (_, all, best) => {
  expect(bestFive(cards(all))).toEqual(cards(best));
  expect(value(best)).toBe(value(all));
});
