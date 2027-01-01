import { isDeepStrictEqual } from 'node:util';
import {
  defaultConfig,
  readConfig,
  typeOf,
  type BotMove,
  type Ctx,
  type GameConfig,
  type GameModule,
  type Rng,
  type SeatId,
  type SeatStatus,
  type Viewer,
} from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { pure } from './pure.ts';

/** A state in which one secret is different. */
export interface ChangedSecret<State> {
  /** The seats that may know this secret. Everyone else's view must stay the same. */
  knownBy: readonly SeatId[];
  state: State;
}

export interface CheckOptions<State, Action> {
  /**
   * Something this player might try now, whether it is allowed or not. The checks play whole
   * matches with it, so it must often be a legal action and sometimes a refused one.
   */
  act(state: State, seat: SeatId, rng: Rng): Action;
  /**
   * For every secret in the state, a copy of the state in which only that secret is different:
   * every place in the state that holds it or was made from it. Also asked once the match is over,
   * where a secret that everyone may see then is left out. Null for a game without secrets.
   */
  secrets: ((state: State, rng: Rng) => ChangedSecret<State>[]) | null;
  /** How many random matches to play. Always enough for every number of players and every option. */
  matches?: number;
  /** A match that takes more steps than this counts as never ending. */
  maxSteps?: number;
}

/**
 * Plays random matches and throws if the game breaks the contract in packages/game-sdk:
 * impure or random by itself, state or views that are not plain JSON, a refused action that
 * changes something, a secret that reaches the wrong player, or a match that never ends.
 */
export function checkGame<State, Action, View, Config extends GameConfig>(
  game: GameModule<State, Action, View, Config>,
  options: CheckOptions<State, Action>,
): void {
  if (!readConfig(game.manifest, defaultConfig(game.manifest))) {
    throw new Error('a setting has a default that is not one of its options');
  }
  const totals = { allowed: 0, refused: 0, secrets: 0 };
  const { minPlayers, maxPlayers, settings } = game.manifest;
  const choices = Object.values(settings).map((setting) => setting.options.length);
  const matches = Math.max(options.matches ?? 30, maxPlayers - minPlayers + 1, ...choices);
  for (let match = 0; match < matches; match++) {
    try {
      const steps = playMatch(game, options, match, totals);
      replay(steps, match);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${game.manifest.id}, match ${match}: ${reason}`, { cause: error });
    }
  }
  if (totals.allowed === 0) throw new Error('act() never gave a legal action');
  if (totals.refused === 0) throw new Error('act() never gave an action that was refused');
  if (options.secrets && totals.secrets === 0) throw new Error('secrets() never changed a secret');
}

/**
 * Plays matches in which every player is a bot, and throws if a bot is refused, is not pure, or all
 * of them wait for something that never happens. Bots only get what their seat may see.
 */
export function checkBots<State, Action, View, Config extends GameConfig>(
  game: GameModule<State, Action, View, Config>,
  { matches = 10, maxSteps = 20_000 }: { matches?: number; maxSteps?: number } = {},
): void {
  const { minPlayers, maxPlayers } = game.manifest;
  const config = defaultConfig(game.manifest) as Config;
  for (let match = 0; match < Math.max(matches, maxPlayers - minPlayers + 1); match++) {
    const count = minPlayers + (match % (maxPlayers - minPlayers + 1));
    const seats = Array.from({ length: count }, (_, i): SeatId => `seat-${i + 1}`);
    try {
      playBots(game, seats, config, seededRng(`bots-${match}`), maxSteps);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${game.manifest.id}, bots, match ${match}: ${reason}`, { cause: error });
    }
  }
}

function playBots<State, Action, View, Config extends GameConfig>(
  game: GameModule<State, Action, View, Config>,
  seats: readonly SeatId[],
  config: Config,
  rng: Rng,
  maxSteps: number,
): void {
  let now = Date.UTC(2030, 0);
  let state = game.setup({ now, rng }, seats, config);
  const ask = (seat: SeatId) => {
    const view = plain('A view', game.viewFor(state, seat));
    const move = pure(() => game.bot({ now, rng }, view, seat, seats));
    if (move && !(move.waitMs >= 0 && Number.isFinite(move.waitMs))) {
      throw new Error('a bot waits for a time that is not a number from 0 up');
    }
    return move;
  };
  /** What each bot is thinking about, as in the hub. */
  const thinking = new Map<SeatId, { at: number; move: BotMove<Action> }>();
  const think = (seat: SeatId, move: BotMove<Action>) =>
    thinking.set(seat, { at: now + move.waitMs, move });

  for (let steps = 0; steps < maxSteps; steps++) {
    if (game.outcome(state)) return;
    for (const seat of seats) {
      const move = thinking.has(seat) ? null : ask(seat);
      if (move) think(seat, move);
    }
    const [next] = [...thinking].sort(([, a], [, b]) => a.at - b.at);
    const deadline = game.deadline(state);
    if (deadline && (!next || deadline.at <= next[1].at)) {
      now = Math.max(now, deadline.at);
      state = game.onDeadline({ now, rng }, state, deadline.id);
      continue;
    }
    if (!next) throw new Error('all bots wait, and there is no deadline');
    const [seat, { at, move: planned }] = next;
    now = at;
    thinking.delete(seat);
    const move = ask(seat);
    if (!move) continue;
    if (typeOf(move) !== typeOf(planned)) {
      think(seat, move);
      continue;
    }
    const action = game.actionSchema.parse(plain('An action', move.action));
    const result = game.applyAction({ now, rng }, state, seat, action);
    if (!result.ok) throw new Error(`the bot is refused: ${result.reason}`);
    state = result.state;
  }
  throw new Error(`does not end within ${maxSteps} steps`);
}

/** One call that changed the state, and what it gave. */
interface Step<State> {
  now: number;
  run(ctx: Ctx, state: State): State;
  after: State;
}

const rngFor = (match: number) => seededRng(`match-${match}`);

function playMatch<State, Action, View, Config extends GameConfig>(
  game: GameModule<State, Action, View, Config>,
  { act, secrets, maxSteps = 5000 }: CheckOptions<State, Action>,
  match: number,
  totals: { allowed: number; refused: number; secrets: number },
): Step<State>[] {
  const { minPlayers, maxPlayers, settings } = game.manifest;
  /** Decides what happens in this match. Separate from the game's own numbers. */
  const chance = seededRng(`chance-${match}`);
  const pick = <T>(items: readonly T[]): T => items[chance.int(items.length)]!;
  /** Takes each item once in the first matches. */
  const eachThenAny = <T>(items: readonly T[]): T => items[match] ?? pick(items);

  const counts = Array.from({ length: maxPlayers - minPlayers + 1 }, (_, i) => minPlayers + i);
  const count = eachThenAny(counts);
  // Not in every match: leaving would hide that the game cannot be won.
  const someLeave = match % 3 === 2;
  const seats = Array.from({ length: count }, (_, i): SeatId => `seat-${i + 1}`);
  const viewers: Viewer[] = [...seats, 'spectator'];
  const status = new Map<SeatId, SeatStatus>(seats.map((seat) => [seat, 'online']));
  const config = Object.fromEntries(
    Object.entries(settings).map(([key, { options }]) => [key, eachThenAny(options).value]),
  ) as Config;

  let draws = 0;
  const rng = rngFor(match);
  const counted: Rng = {
    int(max) {
      draws++;
      return rng.int(max);
    },
  };

  /** The time of every deadline so far, by id. */
  const deadlines = new Map<string, number>();
  const steps: Step<State>[] = [];
  let now = Date.UTC(2030, 0);
  let state!: State;

  /** Calls the game with a copy of the state and checks that it leaves that alone. */
  function call<T>(work: (state: State) => T): T {
    const given = copy(state);
    const result = pure(() => work(given));
    if (!isDeepStrictEqual(given, state)) throw new Error('changes the state it is given');
    return result;
  }

  function step(run: Step<State>['run']) {
    const after = plain('The state', call((given) => run({ now, rng: counted }, given)));
    steps.push({ now, run, after });
    state = after;
  }

  function checkViews() {
    // As text, because the order of keys can give something away, too.
    const show = (from: State, viewer: Viewer) =>
      JSON.stringify(pure(() => game.viewFor(copy(from), viewer)));
    const views = viewers.map((viewer) => {
      const view = plain('A view', call((given) => game.viewFor(given, viewer)));
      if (show(state, viewer) !== JSON.stringify(view)) {
        throw new Error('viewFor() gives another view of the same state');
      }
      return JSON.stringify(view);
    });
    if (!secrets) return;
    for (const secret of secrets(copy(state), chance)) {
      if (isDeepStrictEqual(secret.state, state)) throw new Error('secrets() changed nothing');
      totals.secrets++;
      viewers.forEach((viewer, i) => {
        if (viewer !== 'spectator' && secret.knownBy.includes(viewer)) return;
        if (show(secret.state, viewer) !== views[i]) {
          throw new Error(`${viewer} can see a secret of ${secret.knownBy.join(', ') || 'nobody'}`);
        }
      });
    }
  }

  function tryAction(seat: SeatId) {
    const action = plain('An action', act(copy(state), seat, chance));
    const parsed = pure(() => game.actionSchema.safeParse(action));
    if (!parsed.success) throw new Error('act() gave an action that actionSchema refuses');
    const before = draws;
    const result = call((given) =>
      game.applyAction({ now, rng: counted }, given, seat, parsed.data),
    );
    if (result.ok) {
      totals.allowed++;
      const after = plain('The state', result.state);
      const run: Step<State>['run'] = (ctx, given) => {
        const again = game.applyAction(ctx, given, seat, parsed.data);
        if (!again.ok) throw new Error('refuses an action it allowed before');
        return again.state;
      };
      steps.push({ now, run, after });
      state = after;
      return;
    }
    totals.refused++;
    if (result.reason.trim() === '') throw new Error('refuses an action without a reason');
    if (draws !== before) throw new Error('uses ctx.rng for an action it refuses');
  }

  function changeStatus() {
    const present = seats.filter((seat) => status.get(seat) !== 'left');
    const seat = pick(present);
    // The hub ends a match by itself once everyone has left.
    const mayLeave = someLeave && present.length > 1 && chance.int(4) === 0;
    const next = mayLeave ? 'left' : status.get(seat) === 'online' ? 'offline' : 'online';
    status.set(seat, next);
    step((ctx, given) => game.onSeatStatus(ctx, given, seat, next));
  }

  step((ctx) => game.setup(ctx, seats, config));
  for (let turns = 0; turns <= maxSteps; turns++) {
    checkViews();
    const outcome = plain('The outcome', call((given) => game.outcome(given)));
    if (outcome) {
      const { winners } = outcome;
      if (new Set(winners).size !== winners.length || !winners.every((w) => seats.includes(w))) {
        throw new Error('the outcome names a winner twice, or one who is not in the match');
      }
      return steps;
    }
    now += chance.int(3000);
    const deadline = plain('The deadline', call((given) => game.deadline(given)));
    if (deadline) {
      if ((deadlines.get(deadline.id) ?? deadline.at) !== deadline.at) {
        throw new Error('gives a deadline another time but not another id');
      }
      deadlines.set(deadline.id, deadline.at);
    }
    const event = chance.int(60);
    if (deadline && (deadline.at <= now || event === 0)) {
      now = Math.max(now, deadline.at);
      step((ctx, given) => game.onDeadline(ctx, given, deadline.id));
      if (call((given) => game.deadline(given))?.id === deadline.id) {
        throw new Error('keeps the same deadline after onDeadline()');
      }
    } else if (event === 1) {
      changeStatus();
    } else {
      const online = seats.filter((seat) => status.get(seat) === 'online');
      if (online.length > 0) tryAction(pick(online));
    }
  }
  throw new Error(`does not end within ${maxSteps} steps`);
}

/** Plays the same match again from the start. */
function replay<State>(steps: readonly Step<State>[], match: number): void {
  const rng = rngFor(match);
  let state!: State;
  for (const { now, run, after } of steps) {
    state = plain('The state', pure(() => run({ now, rng }, copy(state))));
    if (!isDeepStrictEqual(state, after)) throw new Error('gives another result when replayed');
  }
}

const copy = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/** Gives a copy that went through JSON, and throws if that lost anything, even the sign of -0. */
function plain<T>(what: string, value: T): T {
  if (value === undefined) throw new Error(`${what} is undefined`);
  const result = copy(value);
  if (!isDeepStrictEqual(result, value)) throw new Error(`${what} is not plain JSON`);
  return result;
}
