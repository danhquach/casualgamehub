import type { ConfigOf, GameModule, SeatId } from '@hub/game-sdk';
import { manifest } from '../manifest.ts';
import { actionSchema, type Action, type PlayerView, type View } from '../view.ts';
import { act, leave, optionsOf, splitPots, startHand, type Hand } from './hand.ts';
import { categoryOf, handValue } from './hand-value.ts';

/** No-limit hold'em. For now, a match is one hand. */

export const TURN_MS = 30_000;
const STACK = 1000;
const BLINDS = { small: 10, big: 20 };

export interface State {
  hand: Hand;
  button: SeatId;
  /** Counts turns, so each has its own deadline. */
  turnNumber: number;
  endsAt: number;
}

type Rules = GameModule<State, Action, View, ConfigOf<typeof manifest>>;

const refuse = (reason: string) => ({ ok: false, reason }) as const;

function startTurn(state: State, hand: Hand, now: number): State {
  return { ...state, hand, turnNumber: state.turnNumber + 1, endsAt: now + TURN_MS };
}

export const game: Rules = {
  manifest,
  actionSchema,

  setup({ now, rng }, seats) {
    const button = rng.int(seats.length);
    const order = [...seats.slice(button + 1), ...seats.slice(0, button + 1)];
    // With two players, the one on the button has the small blind.
    const [small, big] = order.length === 2 ? [order[1]!, order[0]!] : [order[0]!, order[1]!];
    const players = order.map((seat) => ({ seat, stack: STACK }));
    const hand = startHand(rng, players, { small, big, amounts: BLINDS });
    return { hand, button: seats[button]!, turnNumber: 1, endsAt: now + TURN_MS };
  },

  applyAction({ now }, state, seat, action) {
    if (state.hand.result) return refuse('The hand is over.');
    if (seat !== state.hand.turn) return refuse('It is not your turn.');
    const next = act(state.hand, action);
    return typeof next === 'string' ? refuse(next) : { ok: true, state: startTurn(state, next, now) };
  },

  onSeatStatus({ now }, state, seat, status) {
    if (status !== 'left' || state.hand.result) return state;
    const hand = leave(state.hand, seat);
    return hand.turn === state.hand.turn
      ? { ...state, hand }
      : startTurn(state, hand, now);
  },

  deadline({ hand, turnNumber, endsAt }) {
    return hand.result ? null : { id: `turn-${turnNumber}`, at: endsAt };
  },

  onDeadline({ now }, state) {
    const type = optionsOf(state.hand)!.call === 0 ? 'check' : 'fold';
    return startTurn(state, act(state.hand, { type }) as Hand, now);
  },

  viewFor({ hand, button, endsAt }, viewer) {
    const { players, street, board, turn, result } = hand;
    const collected = players.map((player) => ({ ...player, paid: player.total - player.bet }));
    return {
      players: players.map(({ seat, stack, bet, folded, did, cards }): PlayerView => {
        const visible = seat === viewer || !!result?.shown.includes(seat);
        const category =
          visible && board.length > 0 ? categoryOf(handValue([...cards, ...board])) : null;
        return { seat, stack, bet, folded, did, cards: visible ? cards : null, category };
      }),
      button,
      street,
      board,
      pots: result?.pots ?? splitPots(collected),
      turn,
      options: optionsOf(hand),
      endsAt: result ? null : endsAt,
    };
  },

  outcome({ hand: { players, result } }) {
    if (!result) return null;
    const winners = players.filter(({ seat }) => result.pots.some(({ seats }) => seats.includes(seat)));
    return { winners: winners.map(({ seat }) => seat) };
  },
};
