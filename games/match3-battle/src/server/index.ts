import type { ConfigOf, Ctx, GameModule, Rng } from '@hub/game-sdk';
import { KINDS, swapProblem, type Kind } from '../board.ts';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  chargeOf,
  EARLY_MS,
  FULL_CHARGE,
  MAX_DEFENCE,
  SKILLS,
  STEP_MS,
  type Action,
  type Move,
  type PlayerView,
  type SkillUse,
  type Swap,
  type View,
} from '../view.ts';
import { bot } from './bot.ts';
import { freeze, newBoard, playSwap } from './play.ts';

/** The rules are in docs/MATCH3_BATTLE.md. */

/** To look at the boards before the first swap. */
export const READY_MS = 3_000;

export interface State {
  config: ConfigOf<typeof manifest>;
  phase: View['phase'];
  /** Exactly what everyone sees. */
  players: [PlayerView, PlayerView];
  /** When the phase ends. Null while waiting, which has no time limit. */
  endsAt: number | null;
  winner: View['winner'];
  end: View['end'];
}

const refuse = (reason: string) => ({ ok: false, reason }) as const;

/** Both players after a skill of `me`, and what it did. */
function useSkill(rng: Rng, kind: Kind, me: PlayerView, other: PlayerView, maxHealth: number) {
  const skill = SKILLS[kind];
  const attack = skill.damage ?? 0;
  const blocked = skill.pierces ? 0 : Math.min(other.defence, attack);
  const damage = Math.min(other.health, attack - blocked);
  const board = freeze(other.board, skill.freezes ?? 0, rng);
  const use: SkillUse = {
    kind,
    damage,
    blocked,
    frozen: board.filter((gem, cell) => gem !== other.board[cell]).length,
    defence: Math.min(MAX_DEFENCE - me.defence, skill.defence ?? 0),
    health: Math.min(maxHealth - me.health, skill.health ?? 0),
  };
  return {
    me: {
      ...me,
      health: me.health + use.health,
      defence: me.defence + use.defence,
      damage: me.damage + damage,
    },
    other: { ...other, health: other.health - damage, defence: other.defence - blocked, board },
    use,
  };
}

/** A swap that is allowed, with everything it does to both players. */
function play(
  { now, rng }: Ctx,
  me: PlayerView,
  other: PlayerView,
  { from, to }: Swap,
  maxHealth: number,
) {
  const { steps, groups, board, replaced } = playSwap(me.board, from, to, rng);
  const charge = [...me.charge];
  groups.forEach((found, step) => {
    for (const { kind, cells } of found) {
      charge[KINDS.indexOf(kind)]! += chargeOf(cells.length, step);
    }
  });
  const skills: SkillUse[] = [];
  KINDS.forEach((kind, i) => {
    for (; charge[i]! >= FULL_CHARGE; charge[i]! -= FULL_CHARGE) {
      // Nothing more can happen to who has lost.
      if (other.health === 0) continue;
      const used = useSkill(rng, kind, me, other, maxHealth);
      ({ me, other } = used);
      skills.push(used.use);
    }
  });
  const move: Move = { id: (me.move?.id ?? 0) + 1, from, to, steps, replaced, skills };
  // Counted from the plan, so swaps that come early do not add up.
  const readyAt = Math.max(now, me.readyAt) + steps.length * STEP_MS;
  return { me: { ...me, board, charge, readyAt, move }, other };
}

/** Once both are ready, the gems are drawn and the countdown starts. */
function setReady({ now, rng }: Ctx, state: State, index: number, ready: boolean): State {
  const change = (each: PlayerView, i: number) => (i === index ? { ...each, ready } : each);
  const [a, b] = state.players;
  const players: State['players'] = [change(a, 0), change(b, 1)];
  if (!players.every((each) => each.ready)) return { ...state, players };
  const endsAt = now + READY_MS;
  const begin = (each: PlayerView) => ({ ...each, board: newBoard(rng), readyAt: endsAt });
  return { ...state, phase: 'ready', players: [begin(players[0]), begin(players[1])], endsAt };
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

  setup(_ctx, seats, config) {
    const player = (index: number): PlayerView => ({
      seat: seats[index]!,
      ready: false,
      health: config.health,
      defence: 0,
      charge: KINDS.map(() => 0),
      damage: 0,
      // Not drawn yet, so waiting gives no time to plan.
      board: [],
      readyAt: 0,
      move: null,
    });
    const players: State['players'] = [player(0), player(1)];
    return { config, phase: 'waiting', players, endsAt: null, winner: null, end: null };
  },

  applyAction(ctx, state, seat, action) {
    const { phase, players, config } = state;
    if (phase === 'over') return refuse('The match is over.');
    const index = players.findIndex((player) => player.seat === seat);
    const me = players[index]!;
    if (action.type === 'ready') {
      if (phase !== 'waiting') return refuse('The match is starting already.');
      return { ok: true, state: setReady(ctx, state, index, action.ready) };
    }
    if (phase !== 'playing') return refuse('The match has not started yet.');
    // The deadline can be a little late.
    if (ctx.now >= state.endsAt!) return refuse('The time is up.');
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
    return phase === 'over' || endsAt === null ? null : { id: phase, at: endsAt };
  },

  onDeadline(_ctx, state) {
    if (state.phase === 'playing') return finishByTime(state);
    // Counted from the plan, so a late timer does not make the match longer.
    return { ...state, phase: 'playing', endsAt: state.endsAt! + state.config.minutes * 60_000 };
  },

  viewFor({ phase, players, config, endsAt, winner, end }) {
    const over = phase === 'over';
    return { phase, players, maxHealth: config.health, endsAt: over ? null : endsAt, winner, end };
  },

  outcome({ phase, winner }) {
    return phase === 'over' ? { winners: winner ? [winner] : [] } : null;
  },

  bot,
};
