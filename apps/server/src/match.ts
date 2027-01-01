import { randomUUID } from 'node:crypto';
import type {
  BotMove,
  Ctx,
  GameConfig,
  GameModule,
  SeatId,
  SeatStatus,
  Viewer,
} from '@hub/game-sdk';
import { strongRng } from '@hub/game-sdk/rng';
import { matchSchema, type ClientData, type MatchInfo, type Player } from '@hub/protocol';
import { HubError } from './hub-error';
import type { Log } from './log';

/** Any game, whatever its own types are. */
export type Game = GameModule<unknown, unknown, unknown>;

/** The longest a Node timer can wait. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** Per seat. Enough to recognise an action that a client sends again. */
const REMEMBERED_ACTIONS = 50;

interface Seat {
  id: SeatId;
  player: Player;
  status: SeatStatus;
  /** Ids of the last actions that were carried out, oldest first. */
  applied: Set<string>;
}

/**
 * One match of one game. Every method finishes its work before it returns, so actions, deadlines
 * and players coming and going are handled one at a time. An exception in the game ends the match.
 */
export class Match {
  readonly id = randomUUID();
  private status: MatchInfo['status'] = 'playing';
  private winners: SeatId[] = [];
  private readonly seats: Seat[];
  private readonly rng = strongRng();
  private state: unknown;
  /** Goes up with every change. */
  version = 0;
  /** What each viewer may see now. */
  private views = new Map<Viewer, unknown>();
  private timer?: NodeJS.Timeout;
  private readonly log: Log;

  constructor(
    private readonly game: Game,
    config: GameConfig,
    players: readonly Player[],
    /** Called after a deadline changed the match. All other changes come from the caller. */
    private readonly onDeadline: () => void,
    log: Log,
  ) {
    this.log = log.with({ match: this.id, game: game.manifest.id });
    this.log.info('match started', { players: players.length });
    this.seats = players.map((player, i) => ({
      id: `seat-${i + 1}`,
      player,
      status: 'online',
      applied: new Set(),
    }));
    const ids = this.seats.map((seat) => seat.id);
    this.change((ctx) => game.setup(ctx, ids, config));
  }

  get running(): boolean {
    return this.status === 'playing';
  }

  info(): MatchInfo {
    return {
      matchId: this.id,
      seats: this.seats.map(({ id, player, status }) => ({ id, player, status })),
      status: this.status,
      winners: this.winners,
    };
  }

  /** What this player may see now. */
  viewFor(playerId: string): { matchId: string; version: number; now: number; view: unknown } | null {
    const viewer = this.seatOf(playerId)?.id ?? 'spectator';
    if (!this.views.has(viewer)) return null;
    const view = this.views.get(viewer);
    return { matchId: this.id, version: this.version, now: Date.now(), view };
  }

  /** Throws a HubError if the action is not carried out. */
  act(playerId: string, { actionId, payload }: ClientData<'action'>): void {
    const seat = this.seatOf(playerId);
    if (!seat) throw new HubError('not_seated');
    if (seat.applied.has(actionId)) return;
    if (!this.running) throw new HubError('no_match');

    this.change((ctx) => {
      const action = this.game.actionSchema.safeParse(payload);
      if (!action.success) throw new HubError('invalid_message');
      const result = this.game.applyAction(ctx, this.state, seat.id, action.data);
      if (!result.ok) throw new HubError('refused', result.reason);
      return result.state;
    });
    if (this.info().status === 'failed') throw new HubError('internal');

    seat.applied.add(actionId);
    if (seat.applied.size > REMEMBERED_ACTIONS) {
      const [oldest] = seat.applied;
      seat.applied.delete(oldest!);
    }
  }

  /** Ends it without a winner, as only bots are left. */
  stop(): void {
    if (this.running) this.end('over');
  }

  /** What this bot does next. It knows only what its seat may see. `bots` are the ids of all bots. */
  botMove(playerId: string, bots: ReadonlySet<string>): BotMove<unknown> | null {
    const seat = this.seatOf(playerId);
    const view = seat && this.viewFor(playerId)?.view;
    if (!seat || !view || !this.running) return null;
    const seats = this.seats.filter(({ player }) => bots.has(player.playerId)).map(({ id }) => id);
    try {
      return this.game.bot({ now: Date.now(), rng: this.rng }, view, seat.id, seats);
    } catch (error) {
      // The match goes on. The deadlines of the game move on from a bot that does nothing.
      this.log.error('bot failed', { error });
      return null;
    }
  }

  /** Tells the game that a player went offline, came back or left. */
  setStatus(playerId: string, status: SeatStatus): void {
    const seat = this.seatOf(playerId);
    if (!seat || seat.status === status) return;
    seat.status = status;
    if (!this.running) return;
    if (this.seats.every((other) => other.status === 'left')) this.end('over');
    else this.change((ctx) => this.game.onSeatStatus(ctx, this.state, seat.id, status));
  }

  /** Shows a player's new name. */
  update(player: Player): void {
    const seat = this.seatOf(player.playerId);
    if (seat) seat.player = player;
  }

  /** One who left has no seat any more: if they come back, they watch. */
  private seatOf(playerId: string) {
    return this.seats.find((seat) => seat.player.playerId === playerId && seat.status !== 'left');
  }

  /** Runs game code that gives the new state. A HubError it throws changes nothing. */
  private change(work: (ctx: Ctx) => unknown): void {
    const { game } = this;
    try {
      const state = work({ now: Date.now(), rng: this.rng });
      if (state === undefined) throw new Error('The game gave no state');
      const viewers: Viewer[] = [...this.seats.map((seat) => seat.id), 'spectator'];
      // Through JSON here, so a view that cannot be sent ends the match and not the server.
      const views = new Map<Viewer, unknown>(
        viewers.map((viewer) => [viewer, JSON.parse(JSON.stringify(game.viewFor(state, viewer)))]),
      );
      const outcome = game.outcome(state);
      const winners = matchSchema.shape.winners.parse(outcome?.winners ?? []);
      const deadline = outcome ? null : game.deadline(state);
      if (deadline && !Number.isFinite(deadline.at)) throw new Error('A deadline without a time');
      this.state = state;
      this.views = views;
      this.version++;
      if (outcome) this.end('over', winners);
      else this.wait(deadline);
    } catch (error) {
      if (error instanceof HubError) throw error;
      // The match is over now, so it does not matter if the text has some of its secrets.
      this.log.error('match failed', { error });
      this.end('failed');
    }
  }

  private end(status: 'over' | 'failed', winners: SeatId[] = []): void {
    clearTimeout(this.timer);
    this.status = status;
    this.winners = winners;
    this.log.info('match ended', { status });
  }

  private wait(deadline: { id: string; at: number } | null): void {
    clearTimeout(this.timer);
    if (deadline) this.startTimer(deadline);
  }

  private startTimer(deadline: { id: string; at: number }): void {
    const { id, at } = deadline;
    const ms = Math.min(Math.max(at - Date.now(), 0), MAX_TIMER_MS);
    this.timer = setTimeout(() => {
      // Too long for one timer, or it went off a little early.
      if (Date.now() < at) return this.startTimer(deadline);
      this.change((ctx) => {
        const state = this.game.onDeadline(ctx, this.state, id);
        // It would go off again at once, forever.
        if (this.game.deadline(state)?.id === id && !this.game.outcome(state)) {
          throw new Error(`The deadline "${id}" is still there after onDeadline()`);
        }
        return state;
      });
      this.onDeadline();
    }, ms).unref();
  }
}
