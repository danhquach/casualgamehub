import { useEffect, useRef, useState, type RefObject } from 'react';
import { fly, middleOf } from '@hub/game-sdk/ui';
import type { View } from '../view.ts';

/** From one card to the next one that is dealt or turned. As in the styles. */
const CARD_MS = 120;
/** With many players, cards come faster, so nobody waits for their own. */
const MOST_STEPS = 8;
/** How long chips take to the pot, or to who won it. */
const CHIPS_MS = 400;

/** How many cards were on the table before the last ones came. Those turn over one after another. */
export function useKnownCards({ handNumber, board }: View): number {
  const [shown, setShown] = useState({ handNumber, known: board.length, count: board.length });
  if (shown.handNumber !== handNumber || shown.count !== board.length) {
    const known = shown.handNumber === handNumber ? shown.count : 0;
    setShown({ handNumber, known, count: board.length });
  }
  return shown.known;
}

/** When a card of a player comes: everyone gets one, and then the second one. */
export const stepOf = (card: number, place: number, players: number) =>
  (card * players + place) * Math.min(1, MOST_STEPS / (2 * players));

/** Whose chips go to the pot and who gets it, between two views. */
export function chipsMoved(before: View, now: View): { paid: string[]; won: string[] } {
  const newHand = before.handNumber !== now.handNumber;
  // A hand can be over at once, when the blinds are all that the players have.
  const ended = now.turn === null && (before.turn !== null || newHand);
  const won = ended ? [...new Set(now.pots.flatMap(({ seats }) => seats))] : [];
  if (newHand || !(ended || before.street !== now.street)) return { paid: [], won };
  // The bets are in the pot now. The last one came together with that.
  const { last } = now;
  const paid = before.players.filter(
    ({ seat, bet }) => bet > 0 || (last?.seat === seat && last.bet > 0),
  );
  return { paid: paid.map(({ seat }) => seat), won };
}

/** After how many steps all cards that came at the end of a hand are turned. */
export function stepsToTurn(before: View, now: View): number {
  const known = before.handNumber === now.handNumber ? before.board.length : 0;
  const shown = now.players.some(({ cards }, i) => cards && !before.players[i]?.cards);
  return Math.max(now.board.length - known, shown ? MOST_STEPS : 0);
}

/** Lets chips fly from the bets to the pot, and from the pot to who won it. */
export function useChips(
  game: RefObject<HTMLElement | null>,
  sky: RefObject<HTMLElement | null>,
  view: View,
) {
  const last = useRef(view);
  useEffect(() => {
    const before = last.current;
    last.current = view;
    const { paid, won } = chipsMoved(before, view);
    if (paid.length + won.length === 0) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const pot = middleOf(game.current!.querySelector('.poker-pot')!);
    const placeOf = (seat: string) =>
      middleOf(game.current!.querySelector(`.poker-seat[data-seat='${seat}']`)!);
    for (const seat of paid) {
      fly(sky.current!, 'poker-chips', placeOf(seat), pot, { duration: CHIPS_MS });
    }
    const delay = CHIPS_MS + stepsToTurn(before, view) * CARD_MS;
    for (const seat of won) {
      fly(sky.current!, 'poker-chips', pot, placeOf(seat), { duration: CHIPS_MS, delay });
    }
  }, [game, sky, view]);
}
