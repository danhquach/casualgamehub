import type { ZodType } from 'zod';
import type { GameConfig, GameManifest } from './manifest.ts';

/** A place in a match. Games never learn who sits there. */
export type SeatId = `seat-${number}`;

/** Who a view is for. */
export type Viewer = SeatId | 'spectator';

/** An offline player may come back. One who left does not, so their seat stays empty. */
export type SeatStatus = 'online' | 'offline' | 'left';

/** The only source of chance in a game. */
export interface Rng {
  /** A whole number from 0 up to, but not including, `max`. Every one is equally likely. */
  int(max: number): number;
}

export interface Ctx {
  /** The time, in milliseconds since 1970. */
  now: number;
  rng: Rng;
}

export type Result<State> =
  | { ok: true; state: State }
  /** `reason` is shown to the player. Fixed text: never repeat what they sent, or tell a secret. */
  | { ok: false; reason: string };

export interface Outcome {
  /** Everyone who won. Empty for a draw. */
  winners: SeatId[];
}

/**
 * The rules of a game, run by the server. Everything here is pure: the same calls always give the
 * same results, and nothing changes the state it is given. See the README for the rules.
 */
export interface GameModule<State, Action, View, Config extends GameConfig = GameConfig> {
  manifest: GameManifest;
  /** Checks what a client sends. Use `z.strictObject`, so unknown keys are rejected. */
  actionSchema: ZodType<Action>;

  /** `seats` holds `minPlayers` to `maxPlayers` seats, in the order of play. */
  setup(ctx: Ctx, seats: readonly SeatId[], config: Config): State;
  /** `action` has passed the schema. Whether `seat` may do it now is up to the game. */
  applyAction(ctx: Ctx, state: State, seat: SeatId, action: Action): Result<State>;
  /** Called on every change. Seats start online. */
  onSeatStatus(ctx: Ctx, state: State, seat: SeatId, status: SeatStatus): State;

  /**
   * What happens by itself if nothing changes, and when. Give it a new `id` whenever `at` changes:
   * that replaces the old deadline.
   */
  deadline(state: State): { id: string; at: number } | null;
  /** Called once per `id`, at or after its time. The new state must have another deadline or none. */
  onDeadline(ctx: Ctx, state: State, id: string): State;

  /** Everything this viewer may know. The only way data leaves the server, so leave secrets out here. */
  viewFor(state: State, viewer: Viewer): View;
  /** Null while the match runs. */
  outcome(state: State): Outcome | null;
}
