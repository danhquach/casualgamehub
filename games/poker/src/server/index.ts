import type { ConfigOf, Ctx, GameModule, SeatId } from '@hub/game-sdk';
import { manifest } from '../manifest.ts';
import {
  actionSchema,
  MAX_MISSED_TURNS,
  type Action,
  type Blinds,
  type LastMove,
  type Move,
  type PlayerView,
  type View,
} from '../view.ts';
import { bot } from './bot.ts';
import { act, leave, optionsOf, splitPots, startHand, type Hand } from './hand.ts';
import { bestFive, categoryOf, handValue } from './hand-value.ts';

/** No-limit hold'em: hand after hand, until one player has all the chips. */

/** The time for a turn of someone who is offline or missed turns. */
export const AWAY_MS = 5_000;
/** After this many missed turns in a row, a player counts as away. */
export const AWAY_AFTER = 2;
/** The break after a hand, and after one where cards were shown. */
export const RESULT_MS = 4_000;
export const SHOWDOWN_MS = 8_000;

interface Player {
  seat: SeatId;
  online: boolean;
  /** Turns in a row without an action, while online. */
  missed: number;
  /** Null while they play. */
  place: number | null;
}

export interface State {
  config: ConfigOf<typeof manifest>;
  startedAt: number;
  phase: View['phase'];
  handNumber: number;
  /** Everyone who was there at the start, in the order around the table. */
  players: Player[];
  /** Has all players who were not out when it began, with their chips. */
  hand: Hand;
  last: LastMove | null;
  blinds: Blinds;
  blindsDoubleAt: number | null;
  /** The places of the last hand. Someone who is out keeps theirs until the next hand. */
  button: SeatId;
  small: SeatId;
  big: SeatId;
  turnStartedAt: number;
  endsAt: number;
  /** Goes up whenever `endsAt` is set, so each time has its own deadline. */
  clock: number;
}

type Rules = GameModule<State, Action, View, ConfigOf<typeof manifest>>;

const refuse = (reason: string) => ({ ok: false, reason }) as const;

const playing = ({ players }: Pick<State, 'players'>) =>
  players.filter(({ place }) => place === null);

const isAway = ({ online, missed }: Player) => !online || missed >= AWAY_AFTER;

/** The players in the order around the table, starting after this one. */
function after(players: readonly Player[], seat: SeatId): Player[] {
  const start = players.findIndex((player) => player.seat === seat) + 1;
  return [...players.slice(start), ...players.slice(0, start)];
}

const nextPlaying = (players: readonly Player[], seat: SeatId): SeatId =>
  after(players, seat).find(({ place }) => place === null)!.seat;

function withPlayer(state: State, seat: SeatId, change: Partial<Player>): State {
  const players = state.players.map((player) =>
    player.seat === seat ? { ...player, ...change } : player,
  );
  return { ...state, players };
}

/** The blinds for a hand that begins now, and when they double again. */
function blindsAt(
  now: number,
  { config, startedAt, players }: Pick<State, 'config' | 'startedAt' | 'players'>,
) {
  const { bigBlind, increaseMinutes, chips } = config;
  const all = chips * players.length;
  const period = increaseMinutes * 60_000;
  const level = period ? Math.floor((now - startedAt) / period) : 0;
  // More than all chips together would change nothing.
  const big = Math.min(bigBlind * 2 ** level, all);
  const blindsDoubleAt = period && big < all ? startedAt + (level + 1) * period : null;
  return { blinds: { small: big / 2, big }, blindsDoubleAt };
}

/** Deals a hand to everyone who is not out. */
function deal(
  state: Omit<State, 'hand' | 'last' | 'blinds' | 'blindsDoubleAt'>,
  stackOf: (seat: SeatId) => number,
  { now, rng }: Ctx,
): State {
  const { players, button, small, big } = state;
  const { blinds, blindsDoubleAt } = blindsAt(now, state);
  const order = after(players, button).filter(({ place }) => place === null);
  const hand = startHand(
    rng,
    order.map(({ seat }) => ({ seat, stack: stackOf(seat) })),
    // Nobody pays a small blind that belongs to someone who is out.
    { small: order.some(({ seat }) => seat === small) ? small : null, big, amounts: blinds },
  );
  return settle({ ...state, phase: 'playing', hand, last: null, blinds, blindsDoubleAt }, now);
}

/**
 * The big blind always goes to the next player, so nobody pays it twice in a row or skips it. The
 * small blind and the button follow, also to the place of someone who is out.
 */
function nextHand(state: State, ctx: Ctx): State {
  const { players, hand, handNumber } = state;
  const big = nextPlaying(players, state.big);
  const headsUp = playing(state).length === 2;
  const small = headsUp ? nextPlaying(players, big) : state.big;
  const button = headsUp ? small : state.small;
  const stackOf = (seat: SeatId) => hand.players.find((player) => player.seat === seat)!.stack;
  return deal({ ...state, handNumber: handNumber + 1, button, small, big }, stackOf, ctx);
}

/** Starts the next turn or, if the hand is over, the break or the end. */
function settle(state: State, now: number): State {
  const { hand } = state;
  if (!hand.result) return setClock({ ...state, turnStartedAt: now }, now);
  const stillIn = hand.players.filter((each) =>
    playing(state).some(({ seat }) => seat === each.seat),
  );
  const broke = stillIn.filter(({ stack }) => stack === 0);
  const left = stillIn.length - broke.length;
  let next = state;
  for (const { seat, total } of broke) {
    // Of those who go out in the same hand, the one who began it with more chips is better.
    const better = broke.filter((other) => other.total > total).length;
    next = withPlayer(next, seat, { place: left + better + 1 });
  }
  if (left === 1) {
    const [winner] = playing(next);
    return { ...withPlayer(next, winner!.seat, { place: 1 }), phase: 'over' };
  }
  if (state.phase === 'result') return next;
  const pause = hand.result.shown.length > 0 ? SHOWDOWN_MS : RESULT_MS;
  return { ...next, phase: 'result', endsAt: now + pause, clock: state.clock + 1 };
}

/** Sets when the turn ends. Who is away gets a short time, and the rest if they come back. */
function setClock(state: State, now: number): State {
  const { config, players, hand, turnStartedAt } = state;
  const player = players.find(({ seat }) => seat === hand.turn)!;
  const full = turnStartedAt + config.turnSeconds * 1000;
  // Never later than the full time, so nobody can stall by going offline again and again.
  const endsAt = isAway(player) ? Math.min(full, now + AWAY_MS) : full;
  return { ...state, endsAt, clock: state.clock + 1 };
}

/** Takes a player out for good. They fold, and their chips are gone. */
function remove(state: State, seat: SeatId, now: number): State {
  const last: LastMove = { seat, did: 'left', bet: 0 };
  const next = { ...withPlayer(state, seat, { place: playing(state).length }), last };
  const hand = leave(state.hand, seat);
  const waiting = hand.turn !== null && hand.turn === state.hand.turn;
  return waiting ? { ...next, hand } : settle({ ...next, hand }, now);
}

function lastMove({ players, turn, highestBet }: Hand, move: Move): LastMove {
  const { seat, stack, bet } = players.find((player) => player.seat === turn)!;
  const paid = { fold: bet, check: bet, call: Math.min(highestBet, bet + stack) };
  return { seat, did: move.type, bet: move.type === 'raise' ? move.to : paid[move.type] };
}

export const game: Rules = {
  manifest,
  actionSchema,

  setup(ctx, seats, config) {
    const players = seats.map((seat) => ({ seat, online: true, missed: 0, place: null }));
    const button = seats[ctx.rng.int(seats.length)]!;
    // With two players, the one on the button has the small blind.
    const small = seats.length === 2 ? button : nextPlaying(players, button);
    const big = nextPlaying(players, small);
    const { now } = ctx;
    const base = { config, startedAt: now, phase: 'playing', handNumber: 1, players } as const;
    const times = { turnStartedAt: now, endsAt: now, clock: 0 };
    return deal({ ...base, button, small, big, ...times }, () => config.chips, ctx);
  },

  applyAction({ now }, state, seat, action) {
    const { players, hand, phase } = state;
    const me = players.find((player) => player.seat === seat);
    if (phase === 'over' || !me || me.place !== null) return refuse('You are not playing.');
    if (action.type === 'back') {
      if (me.missed < AWAY_AFTER) return refuse('You are not away.');
      const next = withPlayer(state, seat, { missed: 0 });
      return { ok: true, state: seat === hand.turn ? setClock(next, now) : next };
    }
    if (hand.result) return refuse('The hand is over.');
    if (seat !== hand.turn) return refuse('It is not your turn.');
    const next = act(hand, action);
    if (typeof next === 'string') return refuse(next);
    const present = withPlayer(state, seat, { missed: 0 });
    const last = lastMove(hand, action);
    return { ok: true, state: settle({ ...present, hand: next, last }, now) };
  },

  onSeatStatus({ now }, state, seat, status) {
    const player = state.players.find((each) => each.seat === seat)!;
    if (state.phase === 'over' || player.place !== null) return state;
    if (status === 'left') return remove(state, seat, now);
    const next = withPlayer(state, seat, { online: status === 'online', missed: 0 });
    return seat === state.hand.turn ? setClock(next, now) : next;
  },

  deadline({ phase, clock, endsAt }) {
    return phase === 'over' ? null : { id: `${phase}-${clock}`, at: endsAt };
  },

  onDeadline(ctx, state) {
    const { players, hand } = state;
    if (hand.result) return nextHand(state, ctx);
    const player = players.find(({ seat }) => seat === hand.turn)!;
    // Offline players are not out: the hub reports when they have left.
    const missed = player.online ? player.missed + 1 : 0;
    if (missed >= MAX_MISSED_TURNS) return remove(state, player.seat, ctx.now);
    const type = optionsOf(hand)!.call === 0 ? 'check' : 'fold';
    const next = act(hand, { type }) as Hand;
    const last = lastMove(hand, { type });
    return settle({ ...withPlayer(state, player.seat, { missed }), hand: next, last }, ctx.now);
  },

  viewFor(state, viewer) {
    const { phase, handNumber, players, hand, last, button } = state;
    const { blinds, blindsDoubleAt, endsAt } = state;
    const { street, board, turn, result } = hand;
    // If all others folded, nothing is shown.
    const compared = result !== null && hand.players.filter(({ folded }) => !folded).length > 1;
    const collected = hand.players.map((each) => ({ ...each, paid: each.total - each.bet }));

    function playerView(player: Player): PlayerView {
      const { seat, place } = player;
      const common = { seat, place, away: place === null && isAway(player) };
      const dealt = hand.players.find((each) => each.seat === seat);
      if (!dealt) {
        const nothing = { stack: 0, bet: 0, did: null, cards: null, category: null };
        return { ...common, ...nothing, folded: true, showdown: null, best: null };
      }
      const { stack, bet, folded, did, cards } = dealt;
      const shown = !!result?.shown.includes(seat);
      const visible = seat === viewer || shown;
      const category =
        visible && board.length > 0 ? categoryOf(handValue([...cards, ...board])) : null;
      const won = shown && result!.pots.some(({ seats }) => seats.includes(seat));
      return {
        ...common,
        stack,
        bet,
        folded,
        did,
        cards: visible ? cards : null,
        category,
        showdown: compared && !folded ? (shown ? 'shown' : 'beaten') : null,
        // The cards on the table first, so that equal hands have the same ones of them.
        best: won ? bestFive([...board, ...cards]) : null,
      };
    }

    return {
      phase,
      handNumber,
      players: players.map(playerView),
      button,
      blinds,
      blindsDoubleAt: phase === 'over' ? null : blindsDoubleAt,
      street,
      board,
      pots: result?.pots ?? splitPots(collected),
      last,
      turn,
      options: optionsOf(hand),
      endsAt: phase === 'over' ? null : endsAt,
    };
  },

  outcome({ phase, players }) {
    if (phase !== 'over') return null;
    return { winners: players.filter(({ place }) => place === 1).map(({ seat }) => seat) };
  },

  bot,
};
