import type { SeatId } from '@hub/game-sdk';
import { rankOf, suitOf, type Category } from '../cards.ts';
import type { Move, Options, PlayerView, Pot, View } from '../view.ts';

const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 'jack', 'queen', 'king', 'ace'];
const SUITS = [
  { name: 'clubs', sign: '♣\u{fe0e}' },
  { name: 'diamonds', sign: '♦\u{fe0e}' },
  { name: 'hearts', sign: '♥\u{fe0e}' },
  { name: 'spades', sign: '♠\u{fe0e}' },
];

/** How a card looks, and its name. */
export function cardText(card: number) {
  const rank = String(RANKS[rankOf(card)]);
  const { name, sign } = SUITS[suitOf(card)]!;
  // "10" or the first letter of "king".
  const short = rank.length > 2 ? rank[0]!.toUpperCase() : rank;
  return { rank: short, sign, name: `${rank} of ${name}` };
}

export const chipsText = (chips: number) => chips.toLocaleString('en');

export function placeText(place: number): string {
  return `${place}${['th', 'st', 'nd', 'rd'][place] ?? 'th'} place`;
}

/** All chips that can be won now, with the bets of this round. */
export function potOf({ pots, players, turn }: View): number {
  const collected = pots.reduce((sum, { amount }) => sum + amount, 0);
  // After the hand, the bets are part of the pots.
  return turn === null ? collected : players.reduce((sum, { bet }) => sum + bet, collected);
}

export const potName = (index: number, count: number) =>
  index === 0 ? 'Main pot' : count > 2 ? `Side pot ${index}` : 'Side pot';

/** What a player did last in this round. */
export function didText({ folded, did, bet, stack }: PlayerView): string {
  if (folded) return 'Folded';
  const chips = chipsText(bet);
  const text = {
    fold: 'Folded',
    check: 'Checked',
    call: `Called ${chips}`,
    raise: `Bet ${chips}`,
    blind: `Blind ${chips}`,
  };
  return [did && text[did], stack === 0 && 'All in'].filter(Boolean).join(', ');
}

type NameOf = (seat: string) => string;
type Range = NonNullable<Options['raise']>;

const HANDS: Readonly<Record<Category, string>> = {
  'High card': 'a high card',
  Pair: 'a pair',
  'Two pair': 'two pair',
  'Three of a kind': 'three of a kind',
  Straight: 'a straight',
  Flush: 'a flush',
  'Full house': 'a full house',
  'Four of a kind': 'four of a kind',
  'Straight flush': 'a straight flush',
};

/** Such as " with a flush", for who won this pot. Empty if all others folded. */
export function handText({ players }: Pick<View, 'players'>, { seats }: Pot): string {
  const winner = players.find(({ seat }) => seat === seats[0]);
  return winner?.showdown === 'shown' && winner.category ? ` with ${HANDS[winner.category]}` : '';
}

/** Whether hands were compared at the end of this one. */
export const wasShowdown = ({ players }: View) => players.some(({ showdown }) => showdown !== null);

/** Whether the match ended with a comparison of hands, and not because someone left after one. */
export function endedByCards(view: View): boolean {
  const { phase, players, pots, last } = view;
  if (phase !== 'over' || !wasShowdown(view)) return false;
  const find = (seat?: SeatId) => players.find((player) => player.seat === seat);
  // Who leaves during the hand folds.
  if (last?.did === 'left' && !find(last.seat)?.folded) return false;
  return pots[0]?.seats.some((seat) => find(seat)?.place === 1) ?? false;
}

/** Who won the hand, and with what. */
export function resultText(view: View, me: PlayerView | null, nameOf: NameOf): string {
  const { pots } = view;
  // Someone who wins several pots is only named once.
  const won = new Map<string, Pot>();
  for (const { amount, seats } of pots) {
    const key = seats.join();
    won.set(key, { seats, amount: amount + (won.get(key)?.amount ?? 0) });
  }
  const texts = [...won.values()].map(({ amount, seats }) => {
    const names = seats.map((seat) => (seat === me?.seat ? 'you' : nameOf(seat)));
    const who = seats[0] === me?.seat ? ['You', ...names.slice(1)] : names;
    const verb = seats.length > 1 ? 'shared' : 'won';
    const how = handText(view, { amount, seats });
    return `${new Intl.ListFormat('en').format(who)} ${verb} ${chipsText(amount)}${how}.`;
  });
  return [...texts, !wasShowdown(view) && 'Everyone else folded.'].filter(Boolean).join(' ');
}

/** What is said about the cards of who did not have to show them. */
export function beatenText({ seat, showdown }: PlayerView, mySeat: SeatId | null): string {
  if (showdown !== 'beaten') return '';
  return seat === mySeat ? 'Beaten, cards not shown to others' : 'Beaten, cards not shown';
}

/** What a player won in this hand, for their place at the table. */
export function wonText({ pots, turn }: View, seat: SeatId): string {
  if (turn !== null) return '';
  const won = pots.filter(({ seats }) => seats.includes(seat));
  const sum = (parts: readonly Pot[]) => chipsText(parts.reduce((all, { amount }) => all + amount, 0));
  const alone = won.filter(({ seats }) => seats.length === 1);
  const shared = won.filter(({ seats }) => seats.length > 1);
  const texts = [
    alone.length > 0 && `Won ${sum(alone)}`,
    shared.length > 0 && `Shares ${sum(shared)}`,
  ].filter(Boolean);
  return texts.length > 0 ? `🏆 ${texts.join(', ')}` : '';
}

/** What happened last. */
export function lastText({ last }: View, me: PlayerView | null, nameOf: NameOf): string {
  if (!last) return '';
  const { seat, did, bet } = last;
  const what = {
    fold: 'folded',
    check: 'checked',
    call: `called ${chipsText(bet)}`,
    raise: `bet ${chipsText(bet)}`,
  };
  const mine = seat === me?.seat;
  // They left, or missed too many turns.
  if (did === 'left') return `${mine ? 'You are' : `${nameOf(seat)} is`} out of the game.`;
  return `${mine ? 'You' : nameOf(seat)} ${what[did]}.`;
}

/** The cards on the table, for a screen reader. */
export function boardText({ board }: View): string {
  if (board.length === 0) return '';
  return `On the table: ${board.map((card) => cardText(card).name).join(', ')}.`;
}

/** What happens now, seen by `me`, who is null for a spectator. */
export function statusText(view: View, me: PlayerView | null, nameOf: NameOf): string {
  const { turn, options } = view;
  if (turn === null) return resultText(view, me, nameOf);
  if (turn !== me?.seat) return `Waiting for ${nameOf(turn)}.`;
  const call = options!.call;
  return call ? `Your turn. It takes ${chipsText(call)} to call.` : 'Your turn. You can check.';
}

/** What it takes this player to call, also while others have the turn. */
export function callOf({ turn, players, street, blinds }: View, me: PlayerView): number {
  if (turn === null || me.folded) return 0;
  // Also if the big blind has fewer chips than that.
  const highest = Math.max(street === 'preflop' ? blinds.big : 0, ...players.map(({ bet }) => bet));
  return Math.min(highest - me.bet, me.stack);
}

/** What to ask before a move that is often a mistake. Null for all others. */
export function questionOf(move: Move, { call, raise }: Options, { stack }: PlayerView) {
  if (move.type === 'fold' && call === 0) {
    return { text: 'You can check for free. Fold anyway?', yes: 'Yes, fold' };
  }
  const allIn = move.type === 'raise' ? move.to === raise?.max : move.type === 'call' && call === stack;
  return allIn ? { text: `Go all in with ${chipsText(stack)}?`, yes: 'Yes, go all in' } : null;
}

/** Amounts that are often bet. All of them are allowed. */
export function presetsOf(view: View, me: PlayerView, { min, max }: Range) {
  const call = callOf(view, me);
  // A bet of the pot counts the chips it takes to call first.
  const share = (part: number) => {
    const to = me.bet + call + Math.floor((potOf(view) + call) * part);
    return Math.min(max, Math.max(min, to));
  };
  return [
    { label: 'Min', to: min },
    { label: '½ pot', to: share(1 / 2) },
    { label: 'Pot', to: share(1) },
    { label: 'All in', to: max },
  ];
}

/** The amount that was typed, such as "1,000", or null if it is not allowed. */
export function amountOf(text: string, { min, max }: { min: number; max: number }): number | null {
  // Not "50,5", which someone may mean as 50.5.
  if (!/^(\d{1,7}|\d{1,3}([ ,]\d{3}){1,2})$/.test(text.trim())) return null;
  const amount = Number(text.replaceAll(/[ ,]/g, ''));
  return amount >= min && amount <= max ? amount : null;
}
