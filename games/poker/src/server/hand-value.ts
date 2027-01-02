import { CATEGORIES, rankOf, suitOf, type Category } from '../cards.ts';

/**
 * How strong the best five of these five to seven cards are. A higher number wins, and equal
 * numbers are an exact tie. Its hexadecimal digits are the category and then the ranks that decide
 * between hands of the same category. Unused digits are 0.
 */
export function handValue(cards: readonly number[]): number {
  // One bit for each rank, by suit.
  const suits: [number, number, number, number] = [0, 0, 0, 0];
  for (const card of cards) suits[suitOf(card) as 0 | 1 | 2 | 3] |= 1 << rankOf(card);
  const [a, b, c, d] = suits;

  // The ranks of which there are at least one, two, three and four.
  const one = a | b | c | d;
  const two = (a & b) | (c & d) | ((a | b) & (c | d));
  const three = (a & b & (c | d)) | (c & d & (a | b));
  const four = a & b & c & d;

  // Seven cards have at most one suit with five.
  const flush = suits.find((suit) => bitCount(suit) >= 5) ?? 0;
  const straightFlush = straightTop(flush);
  if (straightFlush >= 0) return value(8, straightFlush << 16);
  if (four) {
    const rank = highest(four);
    return value(7, (rank << 16) | top(without(one, rank), 1));
  }
  if (three) {
    const rank = highest(three);
    const pairs = without(two, rank);
    if (pairs) return value(6, (rank << 16) | (highest(pairs) << 12));
  }
  if (flush) return value(5, top(flush, 5));
  const straight = straightTop(one);
  if (straight >= 0) return value(4, straight << 16);
  if (three) {
    const rank = highest(three);
    return value(3, (rank << 16) | top(without(one, rank), 2));
  }
  if (two) {
    const rank = highest(two);
    const others = without(two, rank);
    if (!others) return value(1, (rank << 16) | top(without(one, rank), 3));
    const second = highest(others);
    const kicker = top(without(without(one, rank), second), 1);
    return value(2, (rank << 16) | (second << 12) | kicker);
  }
  return value(0, top(one, 5));
}

/** The five of these cards that make the hand. Of equal ones, those that come first. */
export function bestFive(cards: readonly number[]): number[] {
  let best: number[] = [];
  let highest = -1;
  const pick = (from: number, chosen: number[]) => {
    if (chosen.length === 5) {
      const value = handValue(chosen);
      if (value > highest) [best, highest] = [chosen, value];
      return;
    }
    for (let i = from; i < cards.length; i++) pick(i + 1, [...chosen, cards[i]!]);
  };
  pick(0, []);
  return best;
}

export const categoryOf = (handValue: number): Category => CATEGORIES[handValue >> 20]!;

const value = (category: number, ranks: number) => (category << 20) | ranks;

const highest = (ranks: number) => 31 - Math.clz32(ranks);

const without = (ranks: number, rank: number) => ranks & ~(1 << rank);

/** The highest ranks, each in one hexadecimal digit. */
function top(ranks: number, count: number): number {
  let result = 0;
  for (let rest = ranks, i = 0; i < count; i++) {
    const rank = highest(rest);
    result = (result << 4) | rank;
    rest = without(rest, rank);
  }
  return result;
}

/** The highest rank of the best straight, or -1. */
function straightTop(ranks: number): number {
  // One place up, so there is room for an ace below the 2.
  const line = (ranks << 1) | (ranks >> 12);
  const starts = line & (line >> 1) & (line >> 2) & (line >> 3) & (line >> 4);
  return starts ? highest(starts) + 3 : -1;
}

function bitCount(bits: number): number {
  let count = 0;
  for (let rest = bits; rest; rest &= rest - 1) count++;
  return count;
}
