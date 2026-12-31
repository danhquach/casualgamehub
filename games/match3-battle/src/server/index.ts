import type { ConfigOf, Ctx, GameModule } from '@hub/game-sdk';
import { swapProblem, type Group } from '../board.ts';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  EARLY_MS,
  MAX_SHIELD,
  STEP_MS,
  type Action,
  type Move,
  type PlayerView,
  type View,
} from '../view.ts';
import { freeze, newBoard, playSwap } from './play.ts';

/** The rules are in docs/MATCH3_BATTLE.md. */

/** To look at the boards before the first swap. */
export const READY_MS = 3_000;

export interface State {
  config: ConfigOf<typeof manifest>;
  phase: View['phase'];
  /** Exactly what everyone sees. */
  players: [PlayerView, PlayerView];
  endsAt: number;
  winner: View['winner'];
  end: View['end'];
}

const refuse = (reason: string) => ({ ok: false, reason }) as const;

/** How much a group does. `step` counts from 0. */
export function strengthOf(gems: number, step: number): number {
  const strength = gems === 3 ? 3 : gems === 4 ? 6 : 10 + 3 * (gems - 5);
  return strength + 2 * Math.min(step, 3);
}

/** How many gems of the opponent a group freezes. */
export const iceOf = (gems: number) => (gems === 3 ? 0 : gems === 4 ? 2 : 4);

/** What all groups of a move do together. */
function effectOf(steps: readonly Group[][]) {
  const effect = { damage: 0, heart: 0, shield: 0, ice: 0 };
  steps.forEach((groups, step) => {
    for (const { kind, cells } of groups) {
      const strength = strengthOf(cells.length, step);
      effect[kind === 'heart' || kind === 'shield' ? kind : 'damage'] += strength;
      effect.ice += iceOf(cells.length);
    }
  });
  return effect;
}

/** A swap that is allowed, with everything it does to both players. */
function play(
  { now, rng }: Ctx,
  me: PlayerView,
  other: PlayerView,
  { from, to }: Action,
  maxHealth: number,
) {
  const { steps, groups, board, replaced } = playSwap(me.board, from, to, rng);
  const effect = effectOf(groups);
  const blocked = Math.min(other.shield, effect.damage);
  const damage = Math.min(other.health, effect.damage - blocked);
  const health = Math.min(maxHealth - me.health, effect.heart);
  const shield = Math.min(MAX_SHIELD - me.shield, effect.shield);
  const frozenBoard = freeze(other.board, effect.ice, rng);
  const frozen = frozenBoard.filter((gem, cell) => gem !== other.board[cell]).length;
  const id = (me.move?.id ?? 0) + 1;
  const move: Move = { id, from, to, steps, replaced, damage, blocked, health, shield, frozen };
  return {
    me: {
      ...me,
      health: me.health + health,
      shield: me.shield + shield,
      damage: me.damage + damage,
      board,
      // Counted from the plan, so swaps that come early do not add up.
      readyAt: Math.max(now, me.readyAt) + steps.length * STEP_MS,
      move,
    },
    other: {
      ...other,
      health: other.health - damage,
      shield: other.shield - blocked,
      board: frozenBoard,
    },
  };
}

function finish(state: State, end: NonNullable<View['end']>, winner: PlayerView | null): State {
  return { ...state, phase: 'over', end, winner: winner?.seat ?? null };
}

/** When the time is over: more health wins, then more damage. */
function finishByTime(state: State): State {
  const [a, b] = state.players;
  if (a.health !== b.health) return finish(state, 'time', a.health > b.health ? a : b);
  if (a.damage !== b.damage) return finish(state, 'damage', a.damage > b.damage ? a : b);
  return finish(state, 'draw', null);
}

export const game: GameModule<State, Action, View, ConfigOf<typeof manifest>> = {
  manifest,
  actionSchema,

  setup({ now, rng }, seats, config) {
    const endsAt = now + READY_MS;
    const player = (index: number): PlayerView => ({
      seat: seats[index]!,
      health: config.health,
      shield: 0,
      damage: 0,
      board: newBoard(rng),
      readyAt: endsAt,
      move: null,
    });
    const players: State['players'] = [player(0), player(1)];
    return { config, phase: 'ready', players, endsAt, winner: null, end: null };
  },

  applyAction(ctx, state, seat, action) {
    const { phase, players, config } = state;
    if (phase === 'over') return refuse('The match is over.');
    if (phase === 'ready') return refuse('The match has not started yet.');
    const index = players.findIndex((player) => player.seat === seat);
    const me = players[index]!;
    // The deadline can be a little late.
    if (ctx.now >= state.endsAt) return refuse('The time is up.');
    if (ctx.now < me.readyAt - EARLY_MS) return refuse('Your gems are still falling.');
    const problem = swapProblem(me.board, action.from, action.to);
    if (problem) return refuse(problem);

    const played = play(ctx, me, players[1 - index]!, action, config.health);
    const both: State['players'] =
      index === 0 ? [played.me, played.other] : [played.other, played.me];
    const next = { ...state, players: both };
    return { ok: true, state: played.other.health > 0 ? next : finish(next, 'health', played.me) };
  },

  onSeatStatus(_ctx, state, seat, status) {
    if (status !== 'left' || state.phase === 'over') return state;
    return finish(state, 'left', state.players.find((player) => player.seat !== seat)!);
  },

  deadline({ phase, endsAt }) {
    return phase === 'over' ? null : { id: phase, at: endsAt };
  },

  onDeadline(_ctx, state) {
    if (state.phase === 'playing') return finishByTime(state);
    // Counted from the plan, so a late timer does not make the match longer.
    return { ...state, phase: 'playing', endsAt: state.endsAt + state.config.minutes * 60_000 };
  },

  viewFor({ phase, players, config, endsAt, winner, end }) {
    const over = phase === 'over';
    return { phase, players, maxHealth: config.health, endsAt: over ? null : endsAt, winner, end };
  },

  outcome({ phase, winner }) {
    return phase === 'over' ? { winners: winner ? [winner] : [] } : null;
  },
};
