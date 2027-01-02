import type { GameModule } from '@hub/game-sdk';
import { groupsOf, neighboursOf, swapped, swapProblem } from '../board.ts';
import type { Action, View } from '../view.ts';

/** Half of the time it finds the swap that clears the most gems, otherwise any. */
export const bot: GameModule<unknown, Action, View>['bot'] = ({ now, rng }, view, seat) => {
  const { board, ready, readyAt } = view.players.find((player) => player.seat === seat)!;
  if (view.phase === 'waiting' && !ready) {
    return { action: { type: 'ready', ready: true }, waitMs: 800 + rng.int(1200) };
  }
  if (view.phase !== 'playing') return null;
  const swaps = board.flatMap((_, from) =>
    neighboursOf(from)
      .filter((to) => to > from && swapProblem(board, from, to) === null)
      .map((to) => ({ from, to })),
  );
  if (swaps.length === 0) return null;
  const sizeOf = ({ from, to }: (typeof swaps)[number]) =>
    groupsOf(swapped(board, from, to)).reduce((sum, { cells }) => sum + cells.length, 0);
  const best = swaps.reduce((a, b) => (sizeOf(b) > sizeOf(a) ? b : a));
  const { from, to } = rng.int(2) ? best : swaps[rng.int(swaps.length)]!;
  const waitMs = Math.max(0, readyAt - now) + 1800 + rng.int(2200);
  return { action: { type: 'swap', from, to }, waitMs };
};
