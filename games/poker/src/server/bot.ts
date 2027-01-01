import type { GameModule } from '@hub/game-sdk';
import { CATEGORIES, rankOf, suitOf } from '../cards.ts';
import type { Action, PlayerView, View } from '../view.ts';

/** How good each kind of hand is, from 0 to 1, in the order of `CATEGORIES`. */
const WORTH = [0.15, 0.5, 0.7, 0.82, 0.88, 0.92, 0.96, 0.99, 1];

/** Compares how good its cards look with what it costs to stay, and sometimes bluffs. */
export const bot: GameModule<unknown, Action, View>['bot'] = ({ rng }, view, seat) => {
  const { turn, options, players, pots } = view;
  if (turn !== seat || !options) return null;
  const { call, raise } = options;
  const waitMs = 1400 + rng.int(1800);
  const chance = (percent: number) => rng.int(100) < percent;
  const pot =
    pots.reduce((sum, { amount }) => sum + amount, 0) +
    players.reduce((sum, { bet }) => sum + bet, 0);
  // Not always the same with the same cards.
  const strength = strengthOf(view, players.find((player) => player.seat === seat)!);
  const felt = strength + (rng.int(21) - 10) / 100;

  const wantsMore = felt > 0.6 ? chance(50) : chance(4);
  if (raise && wantsMore && (call === 0 || felt > 0.75)) {
    const to = Math.min(raise.max, raise.min + rng.int(Math.ceil(pot / 2) + 1));
    return { action: { type: 'raise', to }, waitMs };
  }
  if (call === 0) return { action: { type: 'check' }, waitMs };
  const price = call / (pot + call);
  return { action: { type: felt >= price ? 'call' : 'fold' }, waitMs };
};

/** From 0 to 1, by what the bot sees: its cards and the ones on the table. */
export function strengthOf(
  { board }: Pick<View, 'board'>,
  { cards, category }: Pick<PlayerView, 'cards' | 'category'>,
): number {
  if (!cards) return 0;
  const [high, low] = cards.map(rankOf).sort((a, b) => b - a) as [number, number];
  if (!category) {
    if (high === low) return 0.55 + high / 30;
    const suited = suitOf(cards[0]) === suitOf(cards[1]) ? 0.05 : 0;
    return (high + low) / 40 + suited + (high - low <= 2 ? 0.05 : 0);
  }
  const ranks = board.map(rankOf);
  // Everyone has a pair that is on the table.
  const shared = new Set(ranks).size < ranks.length;
  const index = CATEGORIES.indexOf(category);
  return WORTH[shared && index > 0 && index < 3 ? index - 1 : index]! + high / 120;
}
