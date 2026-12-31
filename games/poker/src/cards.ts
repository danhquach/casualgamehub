/** A card is a number from 0 to 51: the ranks from 2 to ace, each in four suits. */
export const CARD_COUNT = 52;

/** From 0 for a 2 to 12 for an ace. */
export const rankOf = (card: number) => card >> 2;
/** From 0 to 3. */
export const suitOf = (card: number) => card & 3;

/** The kinds of hands, from the weakest to the strongest. A royal flush is a straight flush. */
export const CATEGORIES = [
  'High card',
  'Pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
] as const;
export type Category = (typeof CATEGORIES)[number];
