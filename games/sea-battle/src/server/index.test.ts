import type { SeatId, Viewer } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkBots, checkGame } from '@hub/game-testkit';
import { describe, expect, test } from 'vitest';
import { CELL_COUNT, cellsOf, fleetCells, freePlaces, randomFleet, SHIPS, type Fleet } from '../fleet';
import { MAX_MISSED_TURNS, type Action } from '../view';
import { game, PLACING_MS, type State } from './index';

const A: SeatId = 'seat-1';
const B: SeatId = 'seat-2';
/** One ship at the start of each of the first five rows. */
const FLEET: Fleet = [0, 10, 20, 30, 40].map((cell) => ({ cell, vertical: false }));
const SHIP_CELLS = fleetCells(FLEET)!.flat();
const TURN_MS = 60_000;

const ctx = (now = 0) => ({ now, rng: seededRng('sea') });
const setup = (): State => ({ ...game.setup(ctx(), [A, B], { turnSeconds: 60 }), turn: A });

function act(state: State, seat: SeatId, action: Action, now = 0): State {
  const result = game.applyAction(ctx(now), state, seat, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

const refusal = (state: State, seat: SeatId, action: Action) => {
  const result = game.applyAction(ctx(), state, seat, action);
  return result.ok ? null : result.reason;
};

const place = (state: State, seat: SeatId, fleet = FLEET) =>
  act(state, seat, { type: 'place', fleet: [...fleet] });
const shoot = (state: State, seat: SeatId, cell: number) => act(state, seat, { type: 'shoot', cell });
/** Both fleets in place, A to shoot. */
const start = () => place(place(setup(), A), B);
const see = (state: State, viewer: Viewer) => game.viewFor(state, viewer);

/** A shoots at these cells, while B always misses. */
function shootAll(state: State, cells: readonly number[]): State {
  let miss = CELL_COUNT - 1;
  for (const cell of cells) {
    state = shoot(state, A, cell);
    if (state.phase === 'playing') state = shoot(state, B, miss--);
  }
  return state;
}

test('keeps to the contract', () => {
  checkGame(game, {
    matches: 15,
    act(state, seat, rng): Action {
      if (state.phase === 'placing') {
        const fleet = randomFleet((max) => rng.int(max));
        // Now and then two ships in the same place.
        return { type: 'place', fleet: rng.int(4) ? [...fleet] : [fleet[0]!, fleet[0]!, ...fleet.slice(2)] };
      }
      // Every other shot is at a ship, or the matches would be long and this test slow.
      const { fleet, shots } = state.sides[seat === A ? B : A]!;
      const left = fleetCells(fleet!)!.flat().filter((cell) => !shots.includes(cell));
      return { type: 'shoot', cell: rng.int(2) ? left[rng.int(left.length)]! : rng.int(CELL_COUNT) };
    },
    secrets(state, rng) {
      if (state.phase === 'over') return [];
      return state.seats.flatMap((seat) => {
        const { fleet, shots } = state.sides[seat]!;
        if (!fleet) return [];
        // Moves one ship that is not sunk, so that every shot still hits or misses as before.
        const cells = fleetCells(fleet)!;
        const index = rng.int(SHIPS.length);
        const own = cells[index]!;
        const hits = own.filter((cell) => shots.includes(cell));
        if (hits.length === own.length) return [];
        const taken = new Set([
          ...cells.flat().filter((cell) => !own.includes(cell)),
          ...shots.filter((cell) => !hits.includes(cell)),
        ]);
        const places = freePlaces(own.length, taken).filter((ship) => {
          const covered = cellsOf(ship, own.length)!;
          return covered.join() !== own.join() && hits.every((cell) => covered.includes(cell));
        });
        if (places.length === 0) return [];
        const moved = fleet.map((ship, i) => (i === index ? places[rng.int(places.length)]! : ship));
        const side = { ...state.sides[seat]!, fleet: moved };
        return [{ knownBy: [seat], state: { ...state, sides: { ...state.sides, [seat]: side } } }];
      });
    },
  });
});

describe('placing', () => {
  test('the match starts once both fleets are in place', () => {
    const one = place(setup(), B);
    expect(one.phase).toBe('placing');
    expect(see(one, A).boards[B]!.ready).toBe(true);
    const both = place(one, A);
    expect(see(both, A)).toMatchObject({ phase: 'playing', turn: A, endsAt: TURN_MS });
  });

  test('a fleet that does not fit is refused, and so is a second one', () => {
    const bad = { type: 'place', fleet: [FLEET[1]!, ...FLEET.slice(1)] } as const;
    expect(refusal(setup(), A, { ...bad, fleet: [...bad.fleet] })).toBe('The ships do not fit like this.');
    const again: Action = { type: 'place', fleet: [...FLEET] };
    expect(refusal(place(setup(), A), A, again)).toBe('Your ships are already in place.');
    expect(refusal(start(), A, again)).toBe('The ships can no longer be moved.');
  });

  test('nobody can shoot yet', () => {
    expect(refusal(setup(), A, { type: 'shoot', cell: 0 })).toBe('You cannot shoot now.');
  });

  test('when the time is up, missing fleets are placed at random', () => {
    const state = place(setup(), A);
    expect(game.deadline(state)!.at).toBe(PLACING_MS);
    const next = game.onDeadline(ctx(PLACING_MS), state, 'placing-0');
    expect(next.phase).toBe('playing');
    expect(next.sides[A]!.fleet).toEqual(FLEET);
    expect(fleetCells(next.sides[B]!.fleet!)).not.toBeNull();
    expect(game.deadline(next)!.at).toBe(PLACING_MS + TURN_MS);
  });

  test('either player can be the first to shoot', () => {
    const first = (seed: string) =>
      game.setup({ now: 0, rng: seededRng(seed) }, [A, B], { turnSeconds: 60 }).turn;
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(first)).size).toBe(2);
  });
});

test.each([
  { type: 'shoot', cell: -1 },
  { type: 'shoot', cell: 100 },
  { type: 'shoot', cell: 1.5 },
  { type: 'shoot', cell: '1' },
  { type: 'shoot', cell: 1, seat: B },
  { type: 'place', fleet: [] },
  { type: 'place', fleet: [...FLEET, FLEET[0]] },
  { type: 'place', fleet: FLEET.map((ship) => ({ ...ship, length: 1 })) },
  { type: 'reveal' },
])('the schema refuses %j', (action) => {
  expect(game.actionSchema.safeParse(action).success).toBe(false);
});

describe('shooting', () => {
  test('players take turns, after a hit as well', () => {
    const state = shoot(start(), A, 0);
    expect(see(state, A).turn).toBe(B);
    expect(refusal(state, A, { type: 'shoot', cell: 1 })).toBe('It is not your turn.');
    expect(see(shoot(state, B, 99), A).turn).toBe(A);
  });

  test('a cell can be shot at once, but by both players', () => {
    let state = shoot(start(), A, 0);
    state = shoot(state, B, 0);
    expect(refusal(state, A, { type: 'shoot', cell: 0 })).toBe('You already shot there.');
  });

  test('hit, miss and sunk', () => {
    expect(see(shoot(start(), A, 5), B).lastShot).toEqual({ by: A, cell: 5, hit: false, sunkShip: null });
    expect(see(shoot(start(), A, 40), B).lastShot).toEqual({ by: A, cell: 40, hit: true, sunkShip: null });
    const state = shoot(shootAll(start(), [40]), A, 41);
    expect(see(state, B).lastShot).toEqual({ by: A, cell: 41, hit: true, sunkShip: 4 });
    expect(see(state, A).boards[B]!.shots).toEqual([
      { cell: 40, hit: true },
      { cell: 41, hit: true },
    ]);
  });

  test('sinking the last ship wins', () => {
    const almost = shootAll(start(), SHIP_CELLS.slice(0, -1));
    expect(game.outcome(almost)).toBeNull();
    const state = shoot(almost, A, SHIP_CELLS.at(-1)!);
    expect(game.outcome(state)).toEqual({ winners: [A] });
    expect(see(state, 'spectator')).toMatchObject({ phase: 'over', end: 'sunk', winner: A, turn: null });
    expect(game.deadline(state)).toBeNull();
  });
});

describe('what others see', () => {
  test('ships stay hidden until they are sunk', () => {
    const state = shootAll(start(), [40, 41, 0]);
    expect(see(state, B).boards[B]!.ships).toHaveLength(5);
    const sloop = { index: 4, cell: 40, vertical: false, sunk: true };
    for (const viewer of [A, 'spectator'] as const) {
      expect(see(state, viewer).boards[B]!.ships).toEqual([sloop]);
    }
    expect(see(state, 'spectator').boards[A]!.ships).toEqual([]);
  });

  test('everyone sees all ships after the match', () => {
    const state = game.onSeatStatus(ctx(), start(), B, 'left');
    expect(see(state, A).boards[B]!.ships).toHaveLength(5);
    expect(see(state, 'spectator').boards[A]!.ships).toHaveLength(5);
  });
});

describe('time and absence', () => {
  const miss = (state: State) => {
    const { id, at } = game.deadline(state)!;
    return game.onDeadline(ctx(at), state, id);
  };

  test('a turn without a shot goes to the other player', () => {
    const state = miss(start());
    expect(see(state, A)).toMatchObject({ turn: B, lastShot: null, endsAt: 2 * TURN_MS });
  });

  test('the time for a shot is the chosen one', () => {
    const quick = game.setup(ctx(), [A, B], { turnSeconds: 30 });
    expect(game.deadline(place(place(quick, A), B))!.at).toBe(30_000);
  });

  test('missing too many turns in a row loses', () => {
    let state = start();
    for (let i = 1; i < MAX_MISSED_TURNS; i++) state = shoot(miss(state), B, i);
    expect(state.phase).toBe('playing');
    expect(see(state, B).boards[A]!.missed).toBe(MAX_MISSED_TURNS - 1);
    state = miss(state);
    expect(see(state, A)).toMatchObject({ phase: 'over', winner: B, end: 'too-slow' });
  });

  test('a shot starts the count again', () => {
    let state = start();
    for (let i = 1; i < MAX_MISSED_TURNS; i++) state = shoot(miss(state), B, i);
    state = shoot(shoot(state, A, 50), B, 50);
    expect(miss(state).phase).toBe('playing');
  });

  test.each(['placing', 'playing'])('leaving while %s gives the other player the win', (phase) => {
    const state = phase === 'placing' ? setup() : start();
    const next = game.onSeatStatus(ctx(), state, A, 'left');
    expect(see(next, B)).toMatchObject({ phase: 'over', winner: B, end: 'left' });
  });

  test('going offline changes nothing', () => {
    const state = start();
    expect(game.onSeatStatus(ctx(), state, A, 'offline')).toBe(state);
  });
});

test('bots play matches to the end, and are never refused', () => {
  checkBots(game);
});
