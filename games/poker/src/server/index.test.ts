import type { SeatId, SeatStatus } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkBots, checkGame } from '@hub/game-testkit';
import { describe, expect, test } from 'vitest';
import { MAX_MISSED_TURNS, type Action } from '../view';
import { optionsOf } from './hand';
import { AWAY_MS, game, RESULT_MS, SHOWDOWN_MS, type State } from './index';

const TURN_MS = 30_000;
const MINUTE = 60_000;
const CONFIG = { chips: 1000, bigBlind: 20, increaseMinutes: 10, turnSeconds: 30 } as const;

const seat = (number: number): SeatId => `seat-${number}`;
const ctx = (now = 0) => ({ now, rng: seededRng('poker') });
const setup = (count = 3, config = {}): State =>
  game.setup(ctx(), Array.from({ length: count }, (_, i) => seat(i + 1)), { ...CONFIG, ...config });

function act(state: State, action: Action, by = state.hand.turn!, now = 0): State {
  const result = game.applyAction(ctx(now), state, by, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}
const expire = (state: State, now = 0) => game.onDeadline(ctx(now), state, '');
const status = (state: State, of: SeatId, to: SeatStatus, now = 0) =>
  game.onSeatStatus(ctx(now), state, of, to);
const view = (state: State) => game.viewFor(state, 'spectator');
const player = (state: State, of: SeatId) => state.players.find((each) => each.seat === of)!;
const stackOf = (state: State, of: SeatId) =>
  state.hand.players.find((each) => each.seat === of)!.stack;

/** Everyone folds until the hand is over. */
function foldAll(state: State): State {
  let next = state;
  while (next.phase === 'playing') next = act(next, { type: 'fold' });
  return next;
}

/** Everyone goes all in or calls that. */
function allIn(state: State): State {
  let next = state;
  while (next.phase === 'playing') {
    const { raise, call } = optionsOf(next.hand)!;
    if (raise) next = act(next, { type: 'raise', to: raise.max });
    else next = act(next, { type: call ? 'call' : 'check' });
  }
  return next;
}

/** The same table, but this player has no chips any more and the next hand begins. */
function without(state: State, ...out: SeatId[]): State {
  const over = foldAll(state);
  const players = over.players.map((each) =>
    out.includes(each.seat) ? { ...each, place: 9 } : each,
  );
  return expire({ ...over, players });
}
/** The places of the button, the small blind that is paid, and the big blind. */
const places = ({ button, hand: { players } }: State) => {
  const paid = (chips: number) => players.find(({ bet, did }) => did === 'blind' && bet === chips);
  const seats = [button, paid(10)?.seat ?? null, paid(20)!.seat];
  return seats.map((each) => each && Number(each.slice(5)));
};
/** A table of four where the first player has the button. */
function table(count = 4): State {
  for (let round = 0; ; round++) {
    const rng = seededRng(`${round}`);
    const seats = Array.from({ length: count }, (_, i) => seat(i + 1));
    const state = game.setup({ now: 0, rng }, seats, CONFIG);
    if (state.button === seat(1)) return state;
  }
}

test('keeps to the contract', () => {
  checkGame(game, {
    matches: 8,
    act({ hand }, _seat, rng): Action {
      const options = optionsOf(hand);
      const raise = options?.raise;
      if (rng.int(30) === 0) return { type: 'back' };
      // Often all in, so that matches are short.
      if (raise && rng.int(3)) {
        return { type: 'raise', to: rng.int(6) ? raise.max : raise.min };
      }
      if (rng.int(8) === 0) return { type: 'fold' };
      return { type: options?.call ? 'call' : 'check' };
    },
    // Also after the match: cards that were not shown stay secret.
    secrets(state, rng) {
      const { hand } = state;
      const { players, deck, result } = hand;
      const hidden = players.filter((each) => !result?.shown.includes(each.seat));
      const reversed = { ...hand, deck: deck.toReversed() };
      const changes = [{ knownBy: [] as SeatId[], state: { ...state, hand: reversed } }];
      if (hidden.length > 0) {
        // One of them at a time, or it takes too long.
        const owner = hidden[rng.int(hidden.length)]!;
        const other = rng.int(deck.length);
        const [first, second] = owner.cards;
        const cards: [number, number] = [deck[other]!, second];
        const swapped = players.map((each) => (each === owner ? { ...each, cards } : each));
        const rest = deck.map((card, i) => (i === other ? first : card));
        changes.push({
          knownBy: [owner.seat],
          state: { ...state, hand: { ...hand, players: swapped, deck: rest } },
        });
      }
      return changes;
    },
  });
});

describe('cards', () => {
  test('everyone sees their own only, and what they have with the table', () => {
    let state = setup();
    const visible = (viewer: SeatId | 'spectator') =>
      game
        .viewFor(state, viewer)
        .players.filter(({ cards }) => cards)
        .map((each) => each.seat);
    expect(visible('seat-1')).toEqual(['seat-1']);
    expect(visible('spectator')).toEqual([]);
    expect(game.viewFor(state, 'seat-1').players.every(({ category }) => !category)).toBe(true);
    state = act(act(act(state, { type: 'call' }), { type: 'call' }), { type: 'check' });
    const { players, board } = game.viewFor(state, 'seat-1');
    expect(board).toHaveLength(3);
    expect(players.filter(({ category }) => category).map((each) => each.seat)).toEqual(['seat-1']);
  });

  test('folded hands stay hidden, also in the break', () => {
    let state = setup();
    const folder = state.hand.turn!;
    state = allIn(act(state, { type: 'fold' }));
    const { players } = view(state);
    expect(players.find((each) => each.seat === folder)!.cards).toBeNull();
    expect(players.filter(({ cards }) => cards)).toHaveLength(2);
  });
});

describe('the end of a hand', () => {
  // An ace, 7, 8, 10 and jack on the table.
  const BOARD = [50, 22, 27, 32, 37];
  /** The player left of the button has three aces, the next one kings, and the button nothing. */
  function rigged(): State {
    const state = setup();
    const own = [[48, 49], [44, 45], [0, 5]] as [number, number][];
    const players = state.hand.players.map((each, i) => ({ ...each, cards: own[i]! }));
    return { ...state, hand: { ...state.hand, players, deck: BOARD } };
  }
  const passive = (state: State) =>
    act(state, { type: optionsOf(state.hand)!.call ? 'call' : 'check' });
  function toRiver(state: State): State {
    while (state.hand.street !== 'river') state = passive(state);
    return state;
  }
  function toEnd(state: State): State {
    while (state.phase === 'playing') state = passive(state);
    return state;
  }
  const see = (state: State, viewer: SeatId | 'spectator' = 'spectator') =>
    state.hand.players.map(
      ({ seat: of }) => game.viewFor(state, viewer).players.find((each) => each.seat === of)!,
    );

  test('without a bet on the river, who is left of the button shows first', () => {
    const state = toEnd(rigged());
    const [first, second, third] = see(state);
    expect(first).toMatchObject({
      showdown: 'shown',
      cards: [48, 49],
      category: 'Three of a kind',
      best: [50, 32, 37, 48, 49],
    });
    const hidden = { showdown: 'beaten', cards: null, category: null, best: null };
    expect(second).toMatchObject(hidden);
    expect(third).toMatchObject(hidden);
    // Only their own player knows what they were.
    expect(see(state, second!.seat).map(({ cards }) => cards)).toEqual([[48, 49], [44, 45], null]);
  });

  test('the last one to bet on the river shows first, and the next ones if they are not beaten', () => {
    const river = toRiver(rigged());
    const state = toEnd(act(passive(passive(river)), { type: 'raise', to: 100 }));
    expect(see(state).map(({ showdown }) => showdown)).toEqual(['shown', 'beaten', 'shown']);
    expect(see(state).map(({ best }) => best !== null)).toEqual([true, false, false]);
  });

  test('with someone all in, everyone who did not fold shows', () => {
    const state = allIn(act(rigged(), { type: 'fold' }));
    expect(see(state).map(({ showdown }) => showdown)).toEqual(['shown', 'shown', null]);
  });

  test('a beaten hand stays hidden when the match is over', () => {
    const state = toEnd(rigged());
    const [winner, beaten, other] = state.hand.players.map((each) => each.seat);
    const over = status(status(state, beaten!, 'left'), other!, 'left');
    expect(over.phase).toBe('over');
    for (const viewer of [winner!, 'spectator'] as const) {
      expect(see(over, viewer)[1]).toMatchObject({ showdown: 'beaten', cards: null, category: null });
    }
  });

  test.each([
    ['bet', (state: State) => act(toRiver(state), { type: 'raise', to: 100 })],
    ['checked', (state: State) => passive(toRiver(state))],
    ['called', (state: State) => passive(state)],
  ])('when all others fold, the last one who %s wins at once and shows nothing', (_, before) => {
    let state = before(rigged());
    const last = state.hand.players.find(
      ({ did }) => did === 'raise' || did === 'check' || did === 'call',
    )!.seat;
    while (state.phase === 'playing') {
      expect(state.hand.turn).not.toBe(last);
      state = act(state, { type: 'fold' });
    }
    expect(state.hand.result).toMatchObject({ pots: [{ seats: [last] }], shown: [] });
    for (const each of see(state)) {
      expect(each).toMatchObject({ showdown: null, cards: null, category: null, best: null });
    }
  });
});

describe('the button and the blinds', () => {
  test('move one place every hand', () => {
    let state = table();
    expect(places(state)).toEqual([1, 2, 3]);
    for (const expected of [[2, 3, 4], [3, 4, 1], [4, 1, 2], [1, 2, 3]]) {
      state = expire(foldAll(state));
      expect(places(state)).toEqual(expected);
      expect(state.hand.players.at(-1)!.seat).toBe(state.button);
    }
    expect(state.handNumber).toBe(5);
  });

  test('when the big blind goes out, nobody pays the next small blind', () => {
    const state = without(table(), seat(3));
    expect(places(state)).toEqual([2, null, 4]);
    // The one after the big blind begins.
    expect(state.hand.turn).toBe(seat(1));
    // Then the button is at the empty place, and the one after it acts first.
    const next = expire(foldAll(state));
    expect(places(next)).toEqual([3, 4, 1]);
    expect(next.hand.players[0]!.seat).toBe(seat(4));
    expect(places(expire(foldAll(next)))).toEqual([4, 1, 2]);
  });

  test('when the small blind goes out, the button is at the empty place', () => {
    expect(places(without(table(), seat(2)))).toEqual([2, 3, 4]);
  });

  test('when the button goes out, nothing changes for the others', () => {
    expect(places(without(table(), seat(1)))).toEqual([2, 3, 4]);
  });

  test('when both blinds go out, both places can be empty', () => {
    const state = without(table(5), seat(2), seat(3));
    expect(places(state)).toEqual([2, null, 4]);
    expect(state.hand.players.map((each) => each.seat)).toEqual([4, 5, 1].map(seat));
  });

  test.each([
    [1, [3, 3, 2]],
    [2, [3, 3, 1]],
    [3, [2, 2, 1]],
  ])('with two left after player %i goes out, the button pays the small blind', (out, expected) => {
    const state = without(table(3), seat(out));
    expect(places(state)).toEqual(expected);
    expect(state.hand.turn).toBe(state.button);
    // From then on, they take turns.
    const [button, , big] = expected;
    expect(places(expire(foldAll(state)))).toEqual([big, big, button]);
  });

  test('nobody pays the big blind twice in a row, whoever goes out', () => {
    const chance = seededRng('blinds');
    for (let round = 0; round < 200; round++) {
      let state = setup(8);
      while (state.players.filter(({ place }) => place === null).length > 2) {
        const before = state.big;
        const alive = state.players.filter(({ place }) => place === null);
        const leaver = alive[chance.int(alive.length)]!.seat;
        state = chance.int(2) ? without(state, leaver) : expire(foldAll(state));
        expect(state.big).not.toBe(before);
        expect(player(state, state.big).place).toBeNull();
      }
    }
  });

  test('double after the chosen time, from the next hand on', () => {
    let state = setup();
    expect(view(state)).toMatchObject({
      blinds: { small: 10, big: 20 },
      blindsDoubleAt: 10 * MINUTE,
    });
    state = expire(foldAll(state), 10 * MINUTE - 1);
    expect(state.blinds.big).toBe(20);
    state = expire(foldAll(state), 10 * MINUTE);
    expect(view(state)).toMatchObject({
      blinds: { small: 20, big: 40 },
      blindsDoubleAt: 20 * MINUTE,
    });
    state = expire(foldAll(state), 35 * MINUTE);
    expect(state.blinds).toEqual({ small: 80, big: 160 });
  });

  test('are never more than all chips, however long it takes', () => {
    const state = expire(foldAll(setup()), 1e12);
    expect(view(state)).toMatchObject({ blinds: { small: 1500, big: 3000 }, blindsDoubleAt: null });
  });

  test('stay the same if they never double', () => {
    const state = expire(foldAll(setup(3, { increaseMinutes: 0 })), 1e9);
    expect(view(state)).toMatchObject({ blinds: { small: 10, big: 20 }, blindsDoubleAt: null });
  });
});

describe('from hand to hand', () => {
  test('there is a break, and the chips stay', () => {
    let state = foldAll(setup());
    expect(view(state)).toMatchObject({ phase: 'result', turn: null, endsAt: RESULT_MS });
    expect(() => act(state, { type: 'fold' }, seat(1))).toThrow('The hand is over.');
    const stacks = [1, 2, 3].map((each) => stackOf(state, seat(each)));
    expect(stacks.toSorted()).toEqual([1000, 1010, 990]);
    state = expire(state, RESULT_MS);
    expect(state).toMatchObject({ phase: 'playing', handNumber: 2 });
    for (const [i, before] of stacks.entries()) {
      const { stack, bet } = state.hand.players.find((each) => each.seat === seat(i + 1))!;
      expect(stack + bet).toBe(before);
    }
  });

  test('the break is longer when cards were shown', () => {
    let state = setup();
    while (state.phase === 'playing') {
      state = act(state, { type: optionsOf(state.hand)!.call ? 'call' : 'check' });
    }
    expect(view(state).endsAt).toBe(SHOWDOWN_MS);
  });

  test('a player without chips is out and sees no more cards', () => {
    let state = allIn(setup(2));
    for (let i = 0; i < 50 && state.phase !== 'over'; i++) state = allIn(expire(state));
    expect(state.phase).toBe('over');
    const [winner] = game.outcome(state)!.winners;
    expect(view(state).players.map(({ place }) => place).toSorted()).toEqual([1, 2]);
    expect(stackOf(state, winner!)).toBe(2000);
    expect(game.deadline(state)).toBeNull();
    expect(() => act(state, { type: 'fold' }, winner)).toThrow('You are not playing.');
  });

  test('who goes out in the same hand: more chips at its start is the better place', () => {
    const start = setup(5);
    const { hand } = start;
    // Four are all in and lose, two of them with the same number of chips.
    const [a, b, c, d, winner] = hand.players.map((each) => each.seat);
    const total = new Map([[a, 300], [b, 500], [c, 300], [d, 100], [winner, 500]]);
    const players = hand.players.map((each) => ({
      ...each,
      total: total.get(each.seat)!,
      bet: total.get(each.seat)!,
      stack: 0,
      cards: (each.seat === winner ? [48, 49] : [0, 5]) as [number, number],
    }));
    const rigged = { ...hand, players, turn: winner!, highestBet: 500, deck: [50, 22, 27, 32, 37] };
    rigged.players[4]!.stack = 1;
    const state = act({ ...start, hand: rigged }, { type: 'check' });
    expect([a, b, c, d, winner].map((each) => player(state, each!).place)).toEqual([3, 2, 3, 5, 1]);
    expect(game.outcome(state)).toEqual({ winners: [winner] });
  });
});

describe('time', () => {
  test('who waits too long checks if possible and otherwise folds', () => {
    let state = setup();
    const slow = state.hand.turn!;
    expect(game.deadline(state)!.at).toBe(TURN_MS);
    state = expire(state, TURN_MS);
    expect(state.hand.players.find((each) => each.seat === slow)!.folded).toBe(true);
    expect(game.deadline(state)!.at).toBe(2 * TURN_MS);
    state = expire(act(state, { type: 'call' }));
    expect(state.hand.street).toBe('flop');
  });

  test('offline players only get a short time, and the rest if they come back', () => {
    const state = setup();
    const { turn } = state.hand;
    const offline = status(state, turn!, 'offline', 1000);
    expect(game.deadline(offline)!.at).toBe(1000 + AWAY_MS);
    expect(game.deadline(offline)!.id).not.toBe(game.deadline(state)!.id);
    expect(view(offline).players.find((each) => each.seat === turn)!.away).toBe(true);
    const back = status(offline, turn!, 'online', 3000);
    expect(game.deadline(back)!.at).toBe(TURN_MS);
    // Going offline and coming back never gives more than the full time.
    const late = status(status(back, turn!, 'offline', TURN_MS - 1), turn!, 'online', TURN_MS - 1);
    expect(game.deadline(late)!.at).toBe(TURN_MS);
    const end = status(back, turn!, 'offline', TURN_MS - 1);
    expect(game.deadline(end)!.at).toBe(TURN_MS);

    // Someone who is offline before their turn gets the short time, too.
    const next = state.hand.players[0]!.seat;
    const after = act(status(state, next, 'offline'), { type: 'call' }, turn!, 2000);
    expect(after.hand.turn).toBe(next);
    expect(game.deadline(after)!.at).toBe(2000 + AWAY_MS);
    // The clock of the others does not change.
    expect(game.deadline(status(state, next, 'offline', 5000))).toEqual(game.deadline(state));
  });

  test('offline players are never put out by the clock', () => {
    let state = status(setup(2, { increaseMinutes: 0 }), seat(1), 'offline');
    for (let i = 0; i < 5 * MAX_MISSED_TURNS && state.phase !== 'over'; i++) {
      state = state.hand.turn === seat(2) ? act(state, { type: 'fold' }) : expire(state);
    }
    expect(player(state, seat(1))).toMatchObject({ place: null, missed: 0 });
  });

  test('who misses two turns in a row is away until they act or say they are back', () => {
    let state = setup(2);
    const { turn: slow } = state.hand;
    const other = slow === seat(1) ? seat(2) : seat(1);
    const away = () => view(state).players.find((each) => each.seat === slow)!.away;
    state = expire(expire(state));
    expect(away()).toBe(false);
    state = expire(act(state, { type: 'fold' }, other));
    expect(away()).toBe(false);
    state = expire(state, 1000);
    expect(away()).toBe(true);
    state = expire(act(expire(state), { type: 'fold' }, other), 2000);
    expect(state.hand.turn).toBe(slow);
    expect(game.deadline(state)!.at).toBe(2000 + AWAY_MS);

    // Whoever reconnects is there again.
    const reloaded = status(status(state, slow!, 'offline'), slow!, 'online');
    expect(player(reloaded, slow!).missed).toBe(0);

    expect(() => act(state, { type: 'back' }, other)).toThrow('You are not away.');
    const back = act(state, { type: 'back' }, slow!, 3000);
    expect(game.deadline(back)!.at).toBe(2000 + TURN_MS);
    expect(player(back, slow!).missed).toBe(0);
    expect(player(act(state, { type: 'call' }), slow!).missed).toBe(0);
  });

  test('a table that everyone forgot ends, also if the blinds never double', () => {
    let state = setup(8, { increaseMinutes: 0 });
    let steps = 0;
    for (; state.phase !== 'over' && steps < 1000; steps++) state = expire(state);
    expect(steps).toBeLessThan(8 * MAX_MISSED_TURNS * 3);
    expect(game.outcome(state)!.winners).toHaveLength(1);
  });
});

describe('leaving', () => {
  test('folds, takes the chips away and gives the last place', () => {
    const state = setup(4);
    const waiting = state.hand.players[1]!.seat;
    const next = status(state, waiting, 'left', 5000);
    expect(player(next, waiting).place).toBe(4);
    expect(next.hand.players[1]).toMatchObject({ folded: true, stack: 0, bet: 20 });
    // The clock of the others goes on.
    expect(game.deadline(next)).toEqual(game.deadline(state));
    const turn = status(state, state.hand.turn!, 'left', 5000);
    expect(game.deadline(turn)!.at).toBe(5000 + TURN_MS);

    const later = expire(foldAll(next));
    expect(later.hand.players.map((each) => each.seat)).not.toContain(waiting);
    const chips = later.hand.players.reduce((sum, { stack, bet }) => sum + stack + bet, 0);
    expect(chips).toBe(4000 - 980);
    expect(view(later).players.find((each) => each.seat === waiting)).toEqual({
      seat: waiting,
      place: 4,
      away: false,
      stack: 0,
      bet: 0,
      folded: true,
      did: null,
      cards: null,
      category: null,
      showdown: null,
      best: null,
    });
    expect(() => act(later, { type: 'fold' }, waiting)).toThrow('You are not playing.');
  });

  test('the last one at the table wins, also when the others leave in the break', () => {
    let state = status(setup(3), seat(1), 'left');
    expect(game.outcome(state)).toBeNull();
    expect(game.outcome(status(state, seat(3), 'left'))).toEqual({ winners: [seat(2)] });
    state = foldAll(state);
    const { endsAt } = state;
    expect(state.phase).toBe('result');
    state = status(state, seat(2), 'left', 100);
    expect(game.outcome(state)).toEqual({ winners: [seat(3)] });

    const rest = status(foldAll(setup(3)), seat(2), 'left', 100);
    expect(rest).toMatchObject({ phase: 'result', endsAt });
    expect(status(state, seat(3), 'left')).toBe(state);
  });

  test('who is already out can leave without changing anything', () => {
    const state = status(setup(3), seat(1), 'left');
    expect(status(state, seat(1), 'left')).toBe(state);
  });
});

test('everyone sees the last move, also when a new round has begun', () => {
  let state = setup(3);
  const [first, second, third] = [state.hand.turn, ...state.hand.players.map((each) => each.seat)];
  expect(view(state).last).toBeNull();
  state = act(state, { type: 'raise', to: 60 });
  expect(view(state).last).toEqual({ seat: first, did: 'raise', bet: 60 });
  state = act(state, { type: 'call' });
  expect(view(state).last).toEqual({ seat: second, did: 'call', bet: 60 });
  state = act(state, { type: 'call' });
  expect(state.hand.street).toBe('flop');
  expect(view(state).last).toEqual({ seat: third, did: 'call', bet: 60 });
  state = expire(state);
  expect(view(state).last).toEqual({ seat: second, did: 'check', bet: 0 });
  state = status(state, first!, 'left');
  expect(view(state).last).toEqual({ seat: first, did: 'left', bet: 0 });
  state = foldAll(state);
  expect(view(state).last).toMatchObject({ seat: third, did: 'fold' });
  expect(view(expire(state)).last).toBeNull();

  // It takes the full big blind to call, even if that player had less.
  const { hand } = setup(3);
  const players = hand.players.map((each) =>
    each.did === 'blind' && each.bet === 20 ? { ...each, bet: 5, total: 5, stack: 0 } : each,
  );
  const short = act({ ...setup(3), hand: { ...hand, players } }, { type: 'call' });
  expect(view(short).last).toEqual({ seat: hand.turn, did: 'call', bet: 20 });
});

test('only the player whose turn it is can act', () => {
  const state = setup();
  const other = state.hand.players[0]!.seat;
  expect(() => act(state, { type: 'fold' }, other)).toThrow('It is not your turn.');
  expect(() => act(state, { type: 'fold' }, seat(9))).toThrow('You are not playing.');
  expect(() => act(state, { type: 'check' })).toThrow('There is a bet to call.');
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
  { type: 'back', to: 40 },
  { type: '__proto__' },
  JSON.parse('{"type":"fold","__proto__":{"to":1}}'),
])('the schema refuses %j', (action) => {
  expect(game.actionSchema.safeParse(action).success).toBe(false);
});

test('bots play matches to the end, and are never refused', () => {
  checkBots(game);
});
