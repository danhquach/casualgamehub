import type { SeatId } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { describe, expect, test } from 'vitest';
import type { Action } from '../view';
import { act, leave, optionsOf, startHand, type Hand } from './hand';
import { handValue } from './hand-value';

const seat = (number: number): SeatId => `seat-${number}`;
/** In the order of play: A is left of the button. */
const [A, B, C, D] = [1, 2, 3, 4].map(seat) as [SeatId, SeatId, SeatId, SeatId];
const amounts = { small: 10, big: 20 };

/** For example "As Td 2c". */
const cards = (text: string) =>
  text.split(' ').map((card) => '23456789TJQKA'.indexOf(card[0]!) * 4 + 'cdhs'.indexOf(card[1]!));

/** A hand with these stacks. The last player has the button. */
function deal(stacks: number[], seed = 'poker'): Hand {
  const players = stacks.map((stack, i) => ({ seat: seat(i + 1), stack }));
  const blinds = stacks.length === 2 ? { small: B, big: A } : { small: A, big: B };
  return startHand(seededRng(seed), players, { ...blinds, amounts });
}

/** The same hand with these cards for the players and the table. */
function rig(hand: Hand, own: string[], board = '2c 7d 9h Js 3s'): Hand {
  const players = hand.players.map((player, i) => ({
    ...player,
    cards: cards(own[i]!) as [number, number],
  }));
  return { ...hand, players, deck: cards(board) };
}

const fold = { type: 'fold' } as const;
const check = { type: 'check' } as const;
const call = { type: 'call' } as const;
const raise = (to: number) => ({ type: 'raise', to }) as const;

function play(hand: Hand, ...actions: Action[]): Hand {
  return actions.reduce((next, action) => {
    const result = act(next, action);
    if (typeof result === 'string') throw new Error(`${next.turn}: ${result}`);
    return result;
  }, hand);
}

const stacks = (hand: Hand) => hand.players.map(({ stack }) => stack);
const bets = (hand: Hand) => hand.players.map(({ bet }) => bet);
const chips = ({ players, result }: Hand) =>
  players.reduce((sum, { stack, total }) => sum + stack + (result ? 0 : total), 0);

test('everyone gets two cards, and no card is dealt twice', () => {
  const { players, deck } = deal(Array<number>(8).fill(1000));
  const all = [...players.flatMap((player) => player.cards), ...deck];
  expect(deck).toHaveLength(36);
  expect(new Set(all).size).toBe(52);
});

describe('the order of play', () => {
  test('with three or more, the blinds are left of the button and the next one begins', () => {
    let hand = deal([1000, 1000, 1000, 1000]);
    expect(bets(hand)).toEqual([10, 20, 0, 0]);
    const order = [C, D, A, B];
    for (const expected of order) {
      expect(hand.turn).toBe(expected);
      hand = play(hand, expected === B ? check : call);
    }
    expect(hand).toMatchObject({ street: 'flop', turn: A });
    expect(hand.board).toHaveLength(3);
    hand = play(hand, check, fold, check, check);
    expect(hand).toMatchObject({ street: 'turn', turn: A });
    hand = play(hand, check, check, check);
    expect(hand).toMatchObject({ street: 'river', turn: A });
    expect(hand.board).toHaveLength(5);
  });

  test('with two, the button has the small blind and begins, then the other one begins', () => {
    let hand = deal([1000, 1000]);
    expect(bets(hand)).toEqual([20, 10]);
    expect(hand.turn).toBe(B);
    hand = play(hand, call);
    expect(hand.turn).toBe(A);
    hand = play(hand, check);
    expect(hand).toMatchObject({ street: 'flop', turn: A });
  });

  test('with nobody for the small blind, only the big blind is paid', () => {
    const players = [A, B, C].map((each) => ({ seat: each, stack: 1000 }));
    const hand = startHand(seededRng('x'), players, { small: null, big: A, amounts });
    expect(bets(hand)).toEqual([20, 0, 0]);
    expect(hand.turn).toBe(B);
  });

  test('the big blind may raise when everyone only called', () => {
    const hand = play(deal([1000, 1000, 1000]), call, call);
    expect(hand.turn).toBe(B);
    expect(optionsOf(hand)).toEqual({ call: 0, raise: { min: 40, max: 1000 } });
    expect(play(hand, raise(60)).turn).toBe(C);
  });

  test('once all others fold, the hand is over and nobody shows cards', () => {
    const hand = play(deal([1000, 1000, 1000]), raise(100), fold, fold);
    expect(hand.turn).toBeNull();
    expect(hand.board).toEqual([]);
    // Nobody called the last 80, so they are not won.
    expect(hand.result).toEqual({ pots: [{ amount: 50, seats: [C] }], shown: [] });
    expect(stacks(hand)).toEqual([990, 980, 1030]);
    expect(act(hand, check)).toBe('The hand is over.');
  });
});

describe('blinds that are more than a player has', () => {
  test('the others still have to pay the full big blind', () => {
    const hand = deal([1000, 5, 1000, 1000]);
    expect(bets(hand)).toEqual([10, 5, 0, 0]);
    expect(optionsOf(hand)).toEqual({ call: 20, raise: { min: 40, max: 1000 } });
  });

  test('with two, the hand is played out if the small blind covers the big one', () => {
    const hand = deal([5, 1000]);
    expect(hand.board).toHaveLength(5);
    expect(hand.result!.pots).toEqual([{ amount: 10, seats: expect.any(Array) }]);
    expect(chips(hand)).toBe(1005);
  });

  test('with two, a small blind that is all in also ends the betting', () => {
    const hand = deal([1000, 10]);
    expect(hand.result!.pots[0]!.amount).toBe(20);
  });

  test('with two, the small blind has to call if the other one is all in for more', () => {
    const hand = deal([15, 1000]);
    expect(hand.turn).toBe(B);
    expect(optionsOf(hand)!.raise).toBeNull();
    expect(play(hand, call).result!.pots[0]!.amount).toBe(30);
    expect(stacks(play(hand, fold))).toEqual([25, 990]);
  });
});

describe('raises', () => {
  test('go up by at least the last raise', () => {
    const hand = deal([1000, 1000, 1000, 1000]);
    expect(act(hand, raise(39))).toBe('You cannot raise to that amount.');
    expect(act(hand, raise(1001))).toBe('You cannot raise to that amount.');
    const raised = play(hand, raise(100));
    expect(optionsOf(raised)).toEqual({ call: 100, raise: { min: 180, max: 1000 } });
    const again = play(raised, raise(300));
    expect(optionsOf(again)).toEqual({ call: 290, raise: { min: 500, max: 1000 } });
  });

  test('start again at the big blind on the next street', () => {
    const hand = play(deal([1000, 1000, 1000]), raise(200), call, call);
    expect(optionsOf(hand)).toEqual({ call: 0, raise: { min: 20, max: 800 } });
  });

  test('checking a bet and calling nothing are refused', () => {
    const hand = deal([1000, 1000, 1000]);
    expect(act(hand, check)).toBe('There is a bet to call.');
    expect(act(play(hand, call, call), call)).toBe('There is nothing to call.');
  });

  test('a short all-in does not let players raise who already acted', () => {
    // C bets 100, D goes all in for 150, A has not acted yet.
    let hand = play(deal([1000, 1000, 1000, 150]), raise(100), raise(150));
    expect(optionsOf(hand)).toEqual({ call: 140, raise: { min: 230, max: 1000 } });
    hand = play(hand, call, fold);
    expect(hand.turn).toBe(C);
    expect(optionsOf(hand)).toEqual({ call: 50, raise: null });
    expect(act(hand, raise(300))).toBe('You cannot raise now.');
    expect(play(hand, call).street).toBe('flop');
  });

  test('short all-ins that add up to a full raise do', () => {
    // C bets 100, then all-ins to 150 and 190: 90 more, and the last raise was 80.
    const hand = play(deal([190, 1000, 1000, 150]), raise(100), raise(150), raise(190), fold);
    expect(hand.turn).toBe(C);
    expect(optionsOf(hand)).toEqual({ call: 90, raise: null });
    const five = [190, 1000, 1000, 1000, 150];
    const open = play(deal(five), raise(100), call, raise(150), raise(190), fold);
    expect(open.turn).toBe(C);
    expect(optionsOf(open)).toEqual({ call: 90, raise: { min: 270, max: 1000 } });
  });

  test('a full raise lets everyone raise again', () => {
    const hand = play(deal([1000, 1000, 1000]), raise(100), raise(300), fold);
    expect(optionsOf(hand)).toEqual({ call: 200, raise: { min: 500, max: 1000 } });
  });

  test('nobody can raise when all others are all in', () => {
    const hand = play(deal([1000, 100, 1000]), fold, call, raise(100));
    expect(hand.turn).toBe(A);
    expect(optionsOf(hand)).toEqual({ call: 80, raise: null });
  });
});

describe('pots', () => {
  test('two side pots, each won by the best hand that paid for it', () => {
    const start = rig(deal([100, 300, 1000, 1000]), ['As Ad', 'Ks Kd', 'Qs Qd', '4s 5d']);
    const hand = play(start, raise(1000), call, call, call);
    expect(hand.result).toEqual({
      pots: [
        { amount: 400, seats: [A] },
        { amount: 600, seats: [B] },
        { amount: 1400, seats: [C] },
      ],
      shown: [A, B, C, D],
    });
    expect(stacks(hand)).toEqual([400, 600, 1400, 0]);
  });

  test('chips of a player who folds are in every pot they paid for', () => {
    const start = rig(deal([100, 1000, 1000]), ['As Ad', 'Ks Kd', 'Qs Qd']);
    // C folds on the flop, after paying 200.
    const hand = play(start, raise(200), call, call, raise(100), fold);
    expect(hand.result!.pots).toEqual([
      { amount: 300, seats: [A] },
      { amount: 200, seats: [B] },
    ]);
    expect(stacks(hand)).toEqual([300, 1000, 800]);
  });

  test('a tie splits the pot, and the odd chips go left of the button', () => {
    const board = 'Tc Jd Qh Ks Ac';
    const start = rig(deal([1000, 1000, 1000]), ['2c 3c', '2d 3d', '2h 3h'], board);
    let hand = play(start, raise(51), call, fold);
    for (let i = 0; i < 6; i++) hand = play(hand, check);
    // 51 + 51 + 20
    expect(hand.result!.pots).toEqual([{ amount: 122, seats: [A, C] }]);
    expect(stacks(hand)).toEqual([1010, 980, 1010]);

    let odd = play(start, raise(51), call, raise(102), fold, call);
    for (let i = 0; i < 6; i++) odd = play(odd, check);
    // 51 + 102 + 102, for two.
    expect(odd.result!.pots).toEqual([{ amount: 255, seats: [A, B] }]);
    expect(stacks(odd)).toEqual([1026, 1025, 949]);
  });

  test('a bet that nobody can match is given back', () => {
    const start = rig(deal([1000, 300]), ['2s 4d', 'As Ad']);
    const hand = play(start, call, raise(1000), call);
    expect(hand.result!.pots).toEqual([{ amount: 600, seats: [B] }]);
    expect(stacks(hand)).toEqual([700, 600]);
  });
});

describe('who shows cards', () => {
  const own = ['Qs Qd', 'As Ad', 'Ks Kd'];

  test('without a bet on the river, from the left of the button, only hands that are not beaten', () => {
    let hand = play(rig(deal([1000, 1000, 1000]), own), call, call, check);
    for (let i = 0; i < 9; i++) hand = play(hand, check);
    // The queens come first, the aces beat them, and the kings do not have to be shown.
    expect(hand.result).toEqual({ pots: [{ amount: 60, seats: [B] }], shown: [A, B] });
  });

  test('the last one to raise on the river comes first', () => {
    let hand = play(rig(deal([1000, 1000, 1000]), own), call, call, check);
    for (let i = 0; i < 6; i++) hand = play(hand, check);
    expect(play(hand, check, raise(50), call, call).result!.shown).toEqual([B]);
    expect(play(hand, check, check, raise(50), call, call).result!.shown).toEqual([C, B]);
  });

  test('players with equal hands all show', () => {
    const board = 'Tc Jd Qh Ks Ac';
    let hand = play(rig(deal([1000, 1000, 1000]), ['2c 3c', '2d 3d', '2h 3h'], board), call, call);
    for (let i = 0; i < 10; i++) hand = play(hand, check);
    expect(hand.result!.shown).toEqual([A, B, C]);
  });

  test('with one player all in, also the others whose hands are beaten', () => {
    const start = rig(deal([200, 1000, 1000]), ['As Ad', 'Ks Kd', 'Qs Qd']);
    let hand = play(start, raise(200), call, call);
    for (let i = 0; i < 6; i++) hand = play(hand, check);
    expect(hand.result!.shown).toEqual([A, B, C]);
  });

  test('with someone all in, everyone who did not fold', () => {
    const hand = play(rig(deal([1000, 1000, 200]), own), raise(200), call, fold);
    expect(hand.turn).toBeNull();
    expect(hand.result!.shown).toEqual([A, C]);
  });
});

describe('leaving', () => {
  test('is a fold, also out of turn, and the chips that were not bet are gone', () => {
    const hand = play(deal([1000, 1000, 1000, 1000]), raise(100));
    const next = leave(hand, B);
    expect(next).toMatchObject({ turn: D });
    expect(next.players[1]).toMatchObject({ folded: true, stack: 0, bet: 20 });
    expect(chips(next)).toBe(3020);
    expect(leave(next, D).turn).toBe(A);
  });

  test('ends the hand when one player is left', () => {
    const hand = leave(play(deal([1000, 1000, 1000]), raise(100), fold), B);
    expect(hand.result).toEqual({ pots: [{ amount: 50, seats: [C] }], shown: [] });
  });

  test('the last one gets all bets, also without having paid', () => {
    // Both blinds leave before the first player acts.
    const hand = leave(leave(deal([1000, 1000, 1000]), A), B);
    expect(hand.result!.pots).toEqual([{ amount: 30, seats: [C] }]);
    expect(stacks(hand)[2]).toBe(1030);
    // And with the small blind, when the raise and the big blind are gone.
    const raised = leave(leave(play(deal([1000, 1000, 1000]), raise(500)), C), B);
    expect(raised.result!.pots).toEqual([{ amount: 530, seats: [A] }]);
  });

  test('ends the round if only that player could still have acted', () => {
    // A is all in, B may raise only because of C.
    let hand = play(deal([100, 1000, 1000]), raise(100), call, call);
    expect(hand).toMatchObject({ street: 'flop', turn: B });
    hand = leave(hand, C);
    expect(hand.board).toHaveLength(5);
    expect(hand.result!.pots[0]!.amount).toBe(300);
  });

  test('leaves the bet in the pot, but nobody wins more of it than they paid', () => {
    const raised = leave(play(deal([100, 1000, 1000, 1000]), raise(500)), C);
    const hand = play(raised, fold, call);
    // A is all in, but B has to pay the 500 or fold.
    expect(hand.turn).toBe(B);
    expect(optionsOf(hand)).toEqual({ call: 480, raise: null });
    const folded = play(hand, fold);
    // 100 from A and C, and the big blind of B. The other 400 of C are gone.
    expect(folded.result!.pots).toEqual([{ amount: 220, seats: [A] }]);
    expect(stacks(folded)).toEqual([220, 980, 0, 1000]);
    // If B pays, they play for all of it.
    const called = play(hand, call).result!.pots.map(({ amount }) => amount);
    expect(called).toEqual([300, 800]);
  });

  test('after the end only takes the chips', () => {
    const over = play(deal([1000, 1000]), fold);
    expect(leave(over, A)).toMatchObject({ result: over.result, players: [{ stack: 0 }, { stack: 990 }] });
  });
});

test('in random hands, no chip is lost or made, and every chip goes to the right player', () => {
  const chance = seededRng('hands');
  const pick = <T>(items: readonly T[]) => items[chance.int(items.length)]!;
  const seen = { sidePots: 0, splits: 0, left: 0, showdowns: 0 };
  for (let round = 0; round < 3000; round++) {
    const start = Array.from({ length: 2 + chance.int(7) }, () => 1 + chance.int(pick([30, 200])));
    let hand = deal(start, `${round}`);
    // Few ranks in some hands, so that there are ties.
    if (round % 3 === 0) {
      hand = { ...hand, deck: cards('Tc Jd Qh Ks Ac') };
    }
    let gone = 0;
    let someoneLeft = false;
    /** The most anyone can win from one player. Not limited for who was not all in. */
    const limitOf = ({ players }: Hand) => {
      const most = players.flatMap(({ folded, total }, i) =>
        folded ? [] : total < start[i]! ? Infinity : total,
      );
      return Math.max(...most);
    };
    for (let steps = 0; !hand.result; steps++) {
      expect(steps).toBeLessThan(300);
      const { call: toCall, raise: range } = optionsOf(hand)!;
      const actions: Action[] = [toCall ? call : check, toCall ? call : check, fold];
      if (range) {
        expect(range.min).toBeLessThanOrEqual(range.max);
        const to = range.min + chance.int(range.max - range.min + 1);
        actions.push(raise(pick([range.min, range.max, to])));
      }
      if (chance.int(40) === 0) {
        const { seat: leaver, stack } = pick(hand.players);
        gone += stack;
        seen.left++;
        someoneLeft = true;
        hand = leave(hand, leaver);
      } else hand = play(hand, pick(actions));
      if (hand.result) {
        // What someone who left paid, if everyone else who paid as much is out or all in.
        const best = limitOf(hand);
        const lost = hand.players.map(({ total }) => Math.max(0, total - best));
        if (!someoneLeft) expect(Math.max(...lost)).toBe(0);
        gone += lost.reduce((sum, chips) => sum + chips, 0);
      }
      const total = chips(hand) + gone;
      expect(total).toBe(start.reduce((sum, stack) => sum + stack, 0));
      expect(hand.players.every((player) => player.stack >= 0 && player.bet >= 0)).toBe(true);
    }

    // The same once more, chip by chip: everyone who paid a chip at this height pays into it, and
    // the best hand among them wins it.
    const { players, board, result } = hand;
    const rivals = players.filter(({ folded }) => !folded);
    const fair = new Map(players.map((player) => [player.seat, 0]));
    const highest = Math.max(...rivals.map(({ total }) => total));
    const limit = Math.min(limitOf(hand), Math.max(...players.map(({ total }) => total)));
    for (let height = 1; height <= limit; height++) {
      const paid = players.filter(({ total }) => total >= height).length;
      const able = rivals.filter(({ total }) => total >= Math.min(height, highest));
      const value = ({ cards: own }: (typeof able)[number]) =>
        able.length > 1 ? handValue([...own, ...board]) : 0;
      const best = Math.max(...able.map(value));
      const winners = able.filter((player) => value(player) === best);
      for (const winner of winners) {
        fair.set(winner.seat, fair.get(winner.seat)! + paid / winners.length);
      }
    }
    const won = new Map(players.map((player) => [player.seat, 0]));
    for (const { amount, seats } of result!.pots) {
      for (const each of seats) won.set(each, won.get(each)! + amount / seats.length);
    }
    for (const player of players) expect(won.get(player.seat)).toBeCloseTo(fair.get(player.seat)!);

    if (result!.pots.length > 1) seen.sidePots++;
    if (result!.pots.some(({ seats }) => seats.length > 1)) seen.splits++;
    if (result!.shown.length > 0) seen.showdowns++;
  }
  // The test is only worth something if all of this happened.
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(100);
});
