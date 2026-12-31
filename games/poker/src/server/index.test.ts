import type { SeatId } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkGame } from '@hub/game-testkit';
import { expect, test } from 'vitest';
import type { Action } from '../view';
import { optionsOf } from './hand';
import { game, TURN_MS, type State } from './index';

const seat = (number: number): SeatId => `seat-${number}`;
const ctx = (now = 0) => ({ now, rng: seededRng('poker') });
const start = (count = 3): State =>
  game.setup(ctx(), Array.from({ length: count }, (_, i) => seat(i + 1)), {});

function act(state: State, action: Action, by = state.hand.turn!): State {
  const result = game.applyAction(ctx(), state, by, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

test('keeps to the contract', () => {
  checkGame(game, {
    act({ hand }, _seat, rng): Action {
      const options = optionsOf(hand);
      const raise = options?.raise;
      if (raise && rng.int(4) === 0) {
        return { type: 'raise', to: rng.int(3) ? raise.min : raise.max };
      }
      if (rng.int(8) === 0) return { type: 'fold' };
      return { type: options?.call ? 'call' : 'check' };
    },
    // Also after the match: cards that were not shown stay secret.
    secrets(state, rng) {
      const { hand } = state;
      const { players, deck, result } = hand;
      const other = rng.int(deck.length);
      const hidden = players.filter((player) => !result?.shown.includes(player.seat));
      return [
        { knownBy: [], state: { ...state, hand: { ...hand, deck: deck.toReversed() } } },
        ...hidden.map(({ seat: owner, cards }) => {
          const [first, second] = cards;
          const swapped = players.map((player) =>
            player.seat === owner
              ? { ...player, cards: [deck[other]!, second] as [number, number] }
              : player,
          );
          const rest = deck.map((card, i) => (i === other ? first : card));
          return {
            knownBy: [owner],
            state: { ...state, hand: { ...hand, players: swapped, deck: rest } },
          };
        }),
      ];
    },
  });
});

test('everyone sees their own cards only, and what they have with the table', () => {
  let state = start();
  const visible = (viewer: SeatId | 'spectator') =>
    game
      .viewFor(state, viewer)
      .players.filter(({ cards }) => cards)
      .map((player) => player.seat);
  expect(visible('seat-1')).toEqual(['seat-1']);
  expect(visible('spectator')).toEqual([]);
  expect(game.viewFor(state, 'seat-1').players.every(({ category }) => category === null)).toBe(true);
  state = act(act(act(state, { type: 'call' }), { type: 'call' }), { type: 'check' });
  const { players, board } = game.viewFor(state, 'seat-1');
  expect(board).toHaveLength(3);
  expect(players.filter(({ category }) => category).map((player) => player.seat)).toEqual(['seat-1']);
});

test('folded hands stay hidden, also after the match', () => {
  let state = start();
  const folder = state.hand.turn!;
  state = act(state, { type: 'fold' });
  while (!game.outcome(state)) {
    state = act(state, { type: optionsOf(state.hand)!.call ? 'call' : 'check' });
  }
  const { players } = game.viewFor(state, 'spectator');
  expect(players.find((player) => player.seat === folder)!.cards).toBeNull();
  expect(players.some(({ cards }) => cards)).toBe(true);
});

test('only the player whose turn it is can act', () => {
  const state = start();
  const other = state.hand.players.find((player) => player.seat !== state.hand.turn)!.seat;
  expect(() => act(state, { type: 'fold' }, other)).toThrow('It is not your turn.');
  expect(() => act(state, { type: 'fold' }, seat(9))).toThrow('It is not your turn.');
  expect(() => act(state, { type: 'check' })).toThrow('There is a bet to call.');
});

test('the button is random, and blinds and turns follow from it', () => {
  const buttons = new Set<SeatId>();
  for (let round = 0; round < 40; round++) {
    const rng = seededRng(`${round}`);
    const state = game.setup({ now: 0, rng }, [seat(1), seat(2), seat(3), seat(4)], {});
    const { players, button } = game.viewFor(state, 'spectator');
    buttons.add(button);
    expect(players.at(-1)!.seat).toBe(button);
    expect(players.map(({ bet }) => bet)).toEqual([10, 20, 0, 0]);
  }
  expect(buttons.size).toBe(4);
});

test('with two players, the button has the small blind and begins', () => {
  let state = start(2);
  const { players, button } = game.viewFor(state, 'spectator');
  expect(players.find((player) => player.seat === button)!.bet).toBe(10);
  expect(state.hand.turn).toBe(button);
  state = act(act(state, { type: 'call' }), { type: 'check' });
  expect(state.hand).toMatchObject({ street: 'flop' });
  expect(state.hand.turn).not.toBe(button);
});

test('the pots are shown without the bets of the round', () => {
  let state = start();
  expect(game.viewFor(state, 'spectator').pots).toEqual([]);
  state = act(act(act(state, { type: 'call' }), { type: 'call' }), { type: 'check' });
  state = act(state, { type: 'raise', to: 100 });
  const { pots } = game.viewFor(state, 'spectator');
  expect(pots).toEqual([{ amount: 60, seats: state.hand.players.map((player) => player.seat) }]);
});

test('who waits too long checks if possible and otherwise folds', () => {
  let state = start();
  const slow = state.hand.turn!;
  expect(game.deadline(state)).toEqual({ id: 'turn-1', at: TURN_MS });
  state = game.onDeadline(ctx(TURN_MS), state, 'turn-1');
  expect(state.hand.players.find((player) => player.seat === slow)!.folded).toBe(true);
  expect(game.deadline(state)).toEqual({ id: 'turn-2', at: 2 * TURN_MS });
  state = act(state, { type: 'call' });
  state = game.onDeadline(ctx(), state, '');
  expect(state.hand.street).toBe('flop');
});

test('someone who leaves folds, and the clock of the others goes on', () => {
  const state = start(4);
  const [, , , button] = state.hand.players;
  const next = game.onSeatStatus(ctx(5000), state, button!.seat, 'left');
  expect(next.hand.players[3]!.folded).toBe(true);
  expect(game.deadline(next)).toEqual(game.deadline(state));
  const turn = game.onSeatStatus(ctx(5000), state, state.hand.turn!, 'left');
  expect(game.deadline(turn)).toEqual({ id: 'turn-2', at: 5000 + TURN_MS });
  expect(game.onSeatStatus(ctx(), state, button!.seat, 'offline')).toBe(state);

  // The last one to act in a round.
  let round = act(act(act(start(), { type: 'call' }), { type: 'call' }), { type: 'check' });
  round = act(round, { type: 'check' });
  round = act(round, { type: 'check' });
  const [first, , last] = round.hand.players;
  expect(round.hand.turn).toBe(last!.seat);
  round = game.onSeatStatus(ctx(7000), round, last!.seat, 'left');
  expect(round.hand).toMatchObject({ street: 'turn', turn: first!.seat });
  expect(game.deadline(round)!.at).toBe(7000 + TURN_MS);
});

test('whoever wins a pot wins the match', () => {
  const state = act(act(start(), { type: 'fold' }), { type: 'fold' });
  expect(game.outcome(state)).toEqual({ winners: [state.hand.players[1]!.seat] });
  expect(game.deadline(state)).toBeNull();
  expect(() => act(state, { type: 'fold' }, seat(1))).toThrow('The hand is over.');
});

test.each([
  null,
  {},
  { type: 'raise' },
  { type: 'raise', to: 0 },
  { type: 'raise', to: -5 },
  { type: 'raise', to: 20.5 },
  { type: 'raise', to: '40' },
  { type: 'raise', to: 1e9 },
  { type: 'raise', to: Infinity },
  { type: 'raise', to: 40, seat: 'seat-2' },
  { type: 'fold', to: 40 },
  { type: '__proto__' },
  JSON.parse('{"type":"fold","__proto__":{"to":1}}'),
])('the schema refuses %j', (action) => {
  expect(game.actionSchema.safeParse(action).success).toBe(false);
});
