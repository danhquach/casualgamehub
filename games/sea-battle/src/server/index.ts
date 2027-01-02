import type { ConfigOf, GameModule, SeatId } from '@hub/game-sdk';
import { CELL_COUNT, fleetCells, randomFleet, type Fleet } from '../fleet.ts';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  MAX_MISSED_TURNS,
  type Action,
  type Board,
  type Mode,
  type View,
} from '../view.ts';
import { bot } from './bot.ts';

export const PLACING_MS = 180_000;

interface Side {
  /** Secret. Null until placed. */
  fleet: Fleet | null;
  /** The cells the other player shot at, oldest first. */
  shots: number[];
  /** Turns in a row that ended without a shot. */
  missed: number;
}

export interface State {
  mode: Mode;
  turnSeconds: number;
  seats: [SeatId, SeatId];
  sides: Record<SeatId, Side>;
  phase: View['phase'];
  /** Who shoots next, or first. */
  turn: SeatId;
  /** In this turn. */
  shotsLeft: number;
  /** Whether there was a shot in this turn. */
  shotFired: boolean;
  /** Goes up with every new time limit, so each has its own deadline. */
  turnNumber: number;
  endsAt: number;
  lastShooter: SeatId | null;
  winner: SeatId | null;
  end: View['end'];
}

type Rules = GameModule<State, Action, View, ConfigOf<typeof manifest>>;

const otherSeat = ({ seats }: State, seat: SeatId): SeatId =>
  seats[0] === seat ? seats[1] : seats[0];

const refuse = (reason: string) => ({ ok: false, reason }) as const;

/** Changes one player's side. */
function withSide(state: State, seat: SeatId, change: Partial<Side>): State {
  return { ...state, sides: { ...state.sides, [seat]: { ...state.sides[seat]!, ...change } } };
}

/** How many shots this player gets in a turn that starts now. */
function shotsFor(state: State, seat: SeatId): number {
  if (state.mode !== 'salvo') return 1;
  const { fleet, shots } = state.sides[seat]!;
  const afloat = fleetCells(fleet!)!.filter((ship) => !ship.every((cell) => shots.includes(cell)));
  return Math.min(afloat.length, CELL_COUNT - state.sides[otherSeat(state, seat)]!.shots.length);
}

function startTurn(state: State, turn: SeatId, now: number): State {
  return {
    ...state,
    phase: 'playing',
    turn,
    shotsLeft: shotsFor(state, turn),
    shotFired: false,
    turnNumber: state.turnNumber + 1,
    endsAt: now + state.turnSeconds * 1000,
  };
}

function finish(state: State, winner: SeatId, end: State['end']): State {
  return { ...state, phase: 'over', winner, end };
}

function place(state: State, seat: SeatId, fleet: Fleet, now: number): State {
  const next = withSide(state, seat, { fleet });
  const ready = next.seats.every((each) => next.sides[each]!.fleet);
  return ready ? startTurn(next, next.turn, now) : next;
}

function shoot(state: State, seat: SeatId, cell: number, now: number): State {
  const target = otherSeat(state, seat);
  const { fleet, shots: before } = state.sides[target]!;
  const shots = [...before, cell];
  let next: State = { ...state, lastShooter: seat };
  next = withSide(next, seat, { missed: 0 });
  next = withSide(next, target, { shots });
  const covered = fleetCells(fleet!)!.flat();
  if (covered.every((each) => shots.includes(each))) return finish(next, seat, 'sunk');
  // With the full time again.
  if (state.mode === 'streak' && covered.includes(cell)) {
    return { ...startTurn(next, seat, now), shotFired: true };
  }
  const shotsLeft = state.shotsLeft - 1;
  return shotsLeft > 0 ? { ...next, shotsLeft, shotFired: true } : startTurn(next, target, now);
}

function boardFor({ fleet, shots, missed }: Side, showAll: boolean): Board {
  const shot = new Set(shots);
  const cells = fleet ? fleetCells(fleet)! : [];
  const covered = new Set(cells.flat());
  const ships = cells.map((own, index) => ({
    index,
    ...fleet![index]!,
    sunk: own.every((cell) => shot.has(cell)),
  }));
  return {
    ready: fleet !== null,
    shots: shots.map((cell) => ({ cell, hit: covered.has(cell) })),
    ships: ships.filter((ship) => showAll || ship.sunk),
    missed,
  };
}

function lastShotOf(state: State): View['lastShot'] {
  const { lastShooter: by } = state;
  if (!by) return null;
  const { fleet, shots } = state.sides[otherSeat(state, by)]!;
  const cell = shots.at(-1)!;
  const shot = new Set(shots);
  const sunkShip = fleetCells(fleet!)!.findIndex(
    (own) => own.includes(cell) && own.every((covered) => shot.has(covered)),
  );
  const hit = fleetCells(fleet!)!.flat().includes(cell);
  return { by, cell, hit, sunkShip: sunkShip === -1 ? null : sunkShip };
}

export const game: Rules = {
  manifest,
  actionSchema,

  setup({ now, rng }, [first, second], { mode, turnSeconds }) {
    const seats: State['seats'] = [first!, second!];
    const side: Side = { fleet: null, shots: [], missed: 0 };
    return {
      mode,
      turnSeconds,
      seats,
      sides: Object.fromEntries(seats.map((seat) => [seat, side])),
      phase: 'placing',
      turn: seats[rng.int(2)]!,
      shotsLeft: 0,
      shotFired: false,
      turnNumber: 0,
      endsAt: now + PLACING_MS,
      lastShooter: null,
      winner: null,
      end: null,
    };
  },

  applyAction(ctx, state, seat, action) {
    if (action.type === 'place') {
      if (state.phase !== 'placing') return refuse('The ships can no longer be moved.');
      if (state.sides[seat]!.fleet) return refuse('Your ships are already in place.');
      if (!fleetCells(action.fleet)) return refuse('The ships do not fit like this.');
      return { ok: true, state: place(state, seat, action.fleet, ctx.now) };
    }
    if (state.phase !== 'playing') return refuse('You cannot shoot now.');
    if (seat !== state.turn) return refuse('It is not your turn.');
    if (state.sides[otherSeat(state, seat)]!.shots.includes(action.cell)) {
      return refuse('You already shot there.');
    }
    return { ok: true, state: shoot(state, seat, action.cell, ctx.now) };
  },

  onSeatStatus(_ctx, state, seat, status) {
    if (status !== 'left' || state.phase === 'over') return state;
    return finish(state, otherSeat(state, seat), 'left');
  },

  deadline({ phase, turnNumber, endsAt }) {
    return phase === 'over' ? null : { id: `${phase}-${turnNumber}`, at: endsAt };
  },

  onDeadline({ now, rng }, state) {
    if (state.phase === 'placing') {
      const late = state.seats.filter((seat) => !state.sides[seat]!.fleet);
      return late.reduce((next, seat) => place(next, seat, randomFleet(rng.int), now), state);
    }
    const { turn } = state;
    const other = otherSeat(state, turn);
    if (state.shotFired) return startTurn(state, other, now);
    const missed = state.sides[turn]!.missed + 1;
    const next = withSide(state, turn, { missed });
    return missed < MAX_MISSED_TURNS
      ? startTurn(next, other, now)
      : finish(next, other, 'too-slow');
  },

  viewFor(state, viewer) {
    const { mode, phase, seats, sides, turn, shotsLeft, shotFired, endsAt, winner, end } = state;
    const boards = seats.map((seat) => [
      seat,
      boardFor(sides[seat]!, seat === viewer || phase === 'over'),
    ]);
    return {
      mode,
      phase,
      boards: Object.fromEntries(boards),
      turn: phase === 'playing' ? turn : null,
      shotsLeft: phase === 'playing' ? shotsLeft : null,
      again: phase === 'playing' && shotFired,
      endsAt: phase === 'over' ? null : endsAt,
      lastShot: lastShotOf(state),
      winner,
      end,
    };
  },

  outcome({ winner }) {
    return winner && { winners: [winner] };
  },

  bot,
};
