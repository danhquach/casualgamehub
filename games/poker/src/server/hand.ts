import type { Rng, SeatId } from '@hub/game-sdk';
import { CARD_COUNT } from '../cards.ts';
import type { Action, Options, PlayerView, Pot, Street } from '../view.ts';
import { handValue } from './hand-value.ts';

/** One hand of no-limit hold'em, from the blinds until the pots are paid. */

export interface HandPlayer {
  seat: SeatId;
  /** The chips in front of them, without the bets. */
  stack: number;
  /** What they bet in this round. */
  bet: number;
  /** What they bet in the whole hand. */
  total: number;
  /** Secret. */
  cards: [number, number];
  folded: boolean;
  /** The highest bet when they last acted in this round, or null if they did not yet. */
  faced: number | null;
  did: PlayerView['did'];
}

export interface Hand {
  /** In the order of play. The first is left of the dealer button. */
  players: HandPlayer[];
  bigBlind: number;
  street: Street;
  board: number[];
  /** Secret. The next card comes first. */
  deck: number[];
  /** What it takes to stay in. */
  highestBet: number;
  /** By how much a raise must go up: as much as the last full bet or raise. */
  minRaise: number;
  /** Who bet or raised last in this round. */
  raiser: SeatId | null;
  /** Null once the hand is over. */
  turn: SeatId | null;
  /** Once the hand is over: who won each pot, and who had to show their cards. */
  result: { pots: Pot[]; shown: SeatId[] } | null;
}

const NEXT_STREET = { preflop: 'flop', flop: 'turn', turn: 'river' } as const;

const inHand = (players: readonly HandPlayer[]) => players.filter(({ folded }) => !folded);

/** Changes one player. */
function withPlayer(hand: Hand, seat: SeatId, change: Partial<HandPlayer>): Hand {
  const players = hand.players.map((player) =>
    player.seat === seat ? { ...player, ...change } : player,
  );
  return { ...hand, players };
}

/** Moves chips from a player's stack to their bet. */
function pay(hand: Hand, { seat, stack, bet, total }: HandPlayer, chips: number): Hand {
  const paid = Math.min(chips, stack);
  return withPlayer(hand, seat, { stack: stack - paid, bet: bet + paid, total: total + paid });
}

/**
 * Deals the cards and takes the blinds. `seats` are in the order of play, starting left of the
 * button. Nobody pays the small blind if `small` is null.
 */
export function startHand(
  rng: Rng,
  seats: readonly { seat: SeatId; stack: number }[],
  blinds: { small: SeatId | null; big: SeatId; amounts: { small: number; big: number } },
): Hand {
  const deck = Array.from({ length: CARD_COUNT }, (_, card) => card);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  let hand: Hand = {
    players: seats.map(({ seat, stack }) => ({
      seat,
      stack,
      bet: 0,
      total: 0,
      cards: [deck.pop()!, deck.pop()!],
      folded: false,
      faced: null,
      did: null,
    })),
    bigBlind: blinds.amounts.big,
    street: 'preflop',
    board: [],
    deck,
    // Also if the big blind has fewer chips than that.
    highestBet: blinds.amounts.big,
    minRaise: blinds.amounts.big,
    raiser: null,
    turn: null,
    result: null,
  };
  for (const kind of ['small', 'big'] as const) {
    const player = hand.players.find(({ seat }) => seat === blinds[kind]);
    if (player) hand = withPlayer(pay(hand, player, blinds.amounts[kind]), player.seat, { did: 'blind' });
  }
  return nextTurn(hand, blinds.big);
}

/** Whether this player has to do something before the round is over. */
function mustAct({ players, highestBet }: Hand, player: HandPlayer): boolean {
  if (player.folded || player.stack === 0) return false;
  const others = players.filter((other) => other !== player);
  // Against players who are all in, there is nothing left to do but to match their bets.
  if (others.every(({ folded, stack }) => folded || stack === 0)) {
    return player.bet < Math.max(...others.map(({ bet }) => bet));
  }
  return player.faced === null || player.bet < highestBet;
}

/** What the player whose turn it is can do, or null once the hand is over. */
export function optionsOf(hand: Hand): Options | null {
  const { players, highestBet, minRaise } = hand;
  const player = players.find(({ seat }) => seat === hand.turn);
  if (!player) return null;
  const { stack, bet, faced } = player;
  const max = bet + stack;
  const someoneCanCall = players.some(
    (other) => other !== player && !other.folded && other.stack > 0,
  );
  // An all-in that is less than a full raise does not let players raise who already acted, unless
  // several of them add up to one.
  const open = faced === null || highestBet - faced >= minRaise;
  return {
    call: Math.min(highestBet - bet, stack),
    raise:
      open && someoneCanCall && max > highestBet
        ? { min: Math.min(highestBet + minRaise, max), max }
        : null,
  };
}

/** Gives the hand after the action of the player whose turn it is, or why it is refused. */
export function act(hand: Hand, action: Action): Hand | string {
  const player = hand.players.find(({ seat }) => seat === hand.turn);
  const options = optionsOf(hand);
  if (!player || !options) return 'The hand is over.';
  const { seat } = player;
  const { call, raise } = options;
  const { highestBet, minRaise } = hand;
  const done = { did: action.type, faced: highestBet };
  switch (action.type) {
    case 'fold':
      return nextTurn(withPlayer(hand, seat, { ...done, folded: true }), seat);
    case 'check':
      if (call > 0) return 'There is a bet to call.';
      return nextTurn(withPlayer(hand, seat, done), seat);
    case 'call':
      if (call === 0) return 'There is nothing to call.';
      return nextTurn(withPlayer(pay(hand, player, call), seat, done), seat);
    case 'raise': {
      const { to } = action;
      if (!raise) return 'You cannot raise now.';
      if (to < raise.min || to > raise.max) return 'You cannot raise to that amount.';
      const next = withPlayer(pay(hand, player, to - player.bet), seat, { ...done, faced: to });
      const by = Math.max(minRaise, to - highestBet);
      return nextTurn({ ...next, highestBet: to, minRaise: by, raiser: seat }, seat);
    }
  }
}

/** Folds for a player who leaves, also out of turn. The chips they did not bet are gone. */
export function leave(hand: Hand, seat: SeatId): Hand {
  if (hand.result) return withPlayer(hand, seat, { stack: 0 });
  const next = withPlayer(hand, seat, { stack: 0, folded: true, did: 'fold' });
  const waitingFor = next.players.find((player) => player.seat === hand.turn)!;
  const goesOn = inHand(next.players).length > 1 && mustAct(next, waitingFor);
  return goesOn ? next : nextTurn(next, hand.turn!);
}

/** Finds who acts after this player. If nobody has to, the round is over. */
function nextTurn(hand: Hand, after: SeatId): Hand {
  const { players } = hand;
  if (inHand(players).length === 1) return finish(returnExtra(hand), []);
  const start = players.findIndex(({ seat }) => seat === after) + 1;
  const next = [...players.slice(start), ...players.slice(0, start)].find((player) =>
    mustAct(hand, player),
  );
  return next ? { ...hand, turn: next.seat } : nextStreet(returnExtra(hand));
}

function nextStreet(hand: Hand): Hand {
  const { players, street, board, deck, bigBlind } = hand;
  if (street === 'river') return finish(hand, whoShows(hand));
  const cards = street === 'preflop' ? 3 : 1;
  const next: Hand = {
    ...hand,
    players: players.map((player) => ({
      ...player,
      bet: 0,
      faced: null,
      did: player.folded ? 'fold' : null,
    })),
    street: NEXT_STREET[street],
    board: [...board, ...deck.slice(0, cards)],
    deck: deck.slice(cards),
    highestBet: 0,
    minRaise: bigBlind,
    raiser: null,
  };
  // The last one is on the button, so the first one acts first.
  return nextTurn(next, players.at(-1)!.seat);
}

/** Gives back the part of the highest bet that nobody matched. */
function returnExtra(hand: Hand): Hand {
  const [highest, second] = [...hand.players].sort((a, b) => b.total - a.total);
  const extra = highest!.total - second!.total;
  // Only someone who left can have folded the highest bet. They get nothing back.
  if (extra === 0 || highest!.folded) return hand;
  const { seat, stack, bet, total } = highest!;
  return withPlayer(hand, seat, { stack: stack + extra, bet: bet - extra, total: total - extra });
}

/**
 * Splits what the players paid into the main pot and side pots. Someone who is all in can only win
 * as much from each other player as they paid themselves. If someone who left paid more than that,
 * the rest is gone, like the chips they did not bet. Who still has chips when all others folded
 * wins everything, however little they paid.
 */
export function splitPots(
  players: readonly { seat: SeatId; folded: boolean; paid: number; stack: number }[],
): Pot[] {
  const rivals = players.filter(({ folded }) => !folded);
  const levels = [...new Set(rivals.map(({ paid }) => paid))].sort((a, b) => a - b);
  const pots = levels.map((level, i): Pot => {
    const from = levels[i - 1] ?? 0;
    const allIn = rivals.every(({ paid, stack }) => paid < level || stack === 0);
    const to = i === levels.length - 1 && !allIn ? Infinity : level;
    const parts = players.map(({ paid }) => Math.max(0, Math.min(paid, to) - from));
    return {
      amount: parts.reduce((sum, part) => sum + part, 0),
      seats: rivals.filter(({ paid }) => paid >= level).map(({ seat }) => seat),
    };
  });
  return pots.filter(({ amount }) => amount > 0);
}

const valueOf = ({ board }: Hand, { cards }: HandPlayer) => handValue([...cards, ...board]);

/**
 * Who has to show their cards after the last round. If someone is all in, everyone. Otherwise the
 * last one to raise comes first, or who is left of the button, and then everyone who is not beaten
 * by the cards already shown.
 */
function whoShows(hand: Hand): SeatId[] {
  const rivals = inHand(hand.players);
  if (rivals.some(({ stack }) => stack === 0)) return rivals.map(({ seat }) => seat);
  const start = Math.max(0, rivals.findIndex(({ seat }) => seat === hand.raiser));
  const shown: SeatId[] = [];
  let best = 0;
  for (const player of [...rivals.slice(start), ...rivals.slice(0, start)]) {
    const value = valueOf(hand, player);
    if (value < best) continue;
    best = value;
    shown.push(player.seat);
  }
  return shown;
}

/** Pays the pots. */
function finish(hand: Hand, shown: SeatId[]): Hand {
  const { players } = hand;
  const stacks = new Map(players.map(({ seat, stack }) => [seat, stack]));
  const pots = splitPots(players.map((player) => ({ ...player, paid: player.total })));
  const won = pots.map(({ amount, seats }): Pot => {
    const rivals = players.filter(({ seat }) => seats.includes(seat));
    // Without a showdown there may be too few cards to compare, but then there is only one player.
    const values = rivals.map((player) => (rivals.length > 1 ? valueOf(hand, player) : 0));
    const best = Math.max(...values);
    const winners = rivals.filter((_, i) => values[i] === best).map(({ seat }) => seat);
    // Chips that cannot be split go to the first winners left of the button, one each.
    winners.forEach((seat, i) => {
      const share = Math.floor((amount + winners.length - 1 - i) / winners.length);
      stacks.set(seat, stacks.get(seat)! + share);
    });
    return { amount, seats: winners };
  });
  return {
    ...hand,
    players: players.map((player) => ({ ...player, stack: stacks.get(player.seat)!, bet: 0 })),
    turn: null,
    result: { pots: won, shown },
  };
}
