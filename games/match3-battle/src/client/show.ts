import {
  columnOf,
  FROZEN,
  groupsOf,
  KINDS,
  kindOf,
  rowOf,
  SIZE,
  type Board,
  type Kind,
} from '../board.ts';
import {
  chargeOf,
  EARLY_MS,
  FULL_CHARGE,
  STEP_MS,
  type Move,
  type PlayerView,
  type Step,
} from '../view.ts';

/** How long two gems take to change places. */
export const SWAP_MS = 150;
/** Steps are shown faster if the server's answer took long, but not faster than this. */
const MIN_STEP_MS = 160;
/** The part of a step in which gems disappear. Then the others fall. */
const CLEARING = 0.4;
/** How long a skill takes to get to whom it is for. */
export const FLY_MS = 300;

export interface ShownGem {
  /** Stays the same while the gem moves. */
  id: number;
  /** As on a board. */
  gem: number;
  /** For a new gem, how many rows it falls. */
  drop: number;
}

/** Gems that were just cleared together. */
export interface Burst {
  /** A new one for every burst. */
  id: number;
  /** `strong` in lines of four or more. */
  cells: readonly { cell: number; kind: Kind; strong: boolean }[];
  /** Which step of the move it is, from 1. */
  combo: number;
  /** How long the step takes. */
  ms: number;
}

export interface Shown {
  /** One for every cell. */
  gems: readonly ShownGem[];
  /** The cells that are being cleared. */
  clearing: readonly number[];
  /** Whether something is going on, so the player cannot swap. */
  busy: boolean;
  /** How long gems fall. */
  fallMs: number;
  /** The last one, which stays here when it is over. */
  burst: Burst | null;
  /** How full the skills are after the steps that were shown. */
  charge: readonly number[];
  /** The last move whose steps were all shown. Its skills are on their way then. */
  done: Move | null;
  /** The last move whose skills have arrived. */
  landed: Move | null;
}

/**
 * Shows a board while gems move. It always ends on the board of the server. A swap of this player
 * is shown before the server has answered.
 */
export class BoardShow {
  private shown: Shown;
  private nextId = 0;
  private readonly listeners = new Set<() => void>();
  /** Goes up whenever something new starts, which stops what was going on. */
  private run = 0;
  /** Until the skills of the last move arrive. */
  private landing?: ReturnType<typeof setTimeout>;
  /** The own swap that the server has not answered yet, and when it was made. */
  private pending: { from: number; to: number; at: number } | null = null;

  constructor(
    private player: PlayerView,
    private readonly now: () => number,
    /** Without movement: every move goes straight to its end. */
    private readonly still: () => boolean,
  ) {
    this.shown = {
      gems: this.fresh(player.board),
      clearing: [],
      busy: false,
      fallMs: 0,
      burst: null,
      charge: player.charge,
      done: player.move,
      landed: player.move,
    };
  }

  get = (): Shown => this.shown;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Call this when the board is on the screen. */
  begin(): void {
    void this.wait();
  }

  /** Stops everything that was going on. */
  stop(): void {
    this.run++;
    clearTimeout(this.landing);
    this.pending = null;
  }

  /** For every new view. */
  update(player: PlayerView): void {
    const before = this.player;
    this.player = player;
    const { move } = player;
    if (move?.id === before.move?.id) {
      // Only the ice can be new. If something is going on, that ends with this board.
      if (!this.shown.busy) this.settle();
      return;
    }
    const swap = this.pending;
    this.pending = null;
    const next = move?.id === (before.move?.id ?? 0) + 1;
    // The skills of the last move go now, if it was not over yet.
    if (before.move && this.shown.done !== before.move && !this.still()) {
      this.cast(before.move, before.charge);
    }
    if (!move || !next) return void this.wait();
    // Too late for the gems, but not for the skills.
    if (this.unlockAt <= this.now()) return void this.wait(!this.still());

    const mine = swap?.from === move.from && swap.to === move.to;
    // The last move is not over yet: go straight to its end.
    if (!mine) this.set({ gems: this.matching(before.board), clearing: [] });
    if (!this.still()) return void this.play(move, mine ? swap.at : null);
    // All steps at once, so gems that stay on the board keep their id.
    if (!mine) this.exchange(move.from, move.to);
    for (const step of move.steps) this.fall(step);
    void this.wait();
  }

  /** Shows an own swap at once. Then either `update` brings the move, or `undo` takes it back. */
  async swap(from: number, to: number): Promise<void> {
    const at = this.now();
    this.pending = { from, to, at };
    const run = this.start();
    this.exchange(from, to);
    if (!(await this.sleep(SWAP_MS, run)) || this.still()) return;
    // What the first step clears is certain, so there is no need to wait for the server.
    this.clear(this.groups().flatMap(({ cells }) => cells), 0, STEP_MS);
  }

  /** The server refused the swap. */
  undo(): void {
    if (!this.pending) return;
    const { from, to } = this.pending;
    this.pending = null;
    void this.back(from, to, this.start());
  }

  /** Shows a swap that makes no line, there and back. */
  async tryOut(from: number, to: number): Promise<void> {
    const run = this.start();
    this.exchange(from, to);
    if (await this.sleep(SWAP_MS, run)) await this.back(from, to, run);
  }

  /** A swap that arrives a little early is allowed, which makes up for some of the way there. */
  private get unlockAt() {
    return this.player.readyAt - EARLY_MS / 2;
  }

  private async back(from: number, to: number, run: number) {
    this.exchange(from, to);
    this.set({ clearing: [] });
    if (await this.sleep(SWAP_MS, run)) this.finish();
  }

  /** `swappedAt` is null if the swap is not shown yet. */
  private async play(move: Move, swappedAt: number | null) {
    const { from, to, steps } = move;
    const run = this.start();
    if (swappedAt === null) {
      swappedAt = this.now();
      this.exchange(from, to);
    }
    const start = swappedAt + SWAP_MS;
    if (!(await this.sleep(start - this.now(), run))) return;
    // The first step may have begun before the server answered.
    const begun = Math.min(this.now() - start, STEP_MS * CLEARING);
    const left = (this.unlockAt - this.now() + begun) / steps.length;
    const stepMs = Math.max(MIN_STEP_MS, Math.min(STEP_MS, left));
    for (const [i, step] of steps.entries()) {
      const groups = this.groups();
      // The first step of an own swap can be on the screen already.
      if (this.shown.clearing.length === 0) this.clear(step.cleared, i, stepMs);
      this.set({ clearing: step.cleared, fallMs: stepMs * (1 - CLEARING) });
      if (!(await this.sleep(stepMs * CLEARING - (i === 0 ? begun : 0), run))) return;
      this.fall(step);
      if (!(await this.sleep(stepMs * (1 - CLEARING), run))) return;
      const charge = [...this.shown.charge];
      for (const { kind, cells } of groups) {
        const at = KINDS.indexOf(kind);
        charge[at] = Math.min(FULL_CHARGE, charge[at]! + chargeOf(cells.length, i));
      }
      this.set({ charge });
    }
    this.cast(move, this.player.charge);
    if (await this.sleep(this.unlockAt - this.now(), run)) this.finish();
  }

  /** Shows the board of the server at once, and waits until the player can swap. */
  private async wait(cast = false) {
    const run = this.start();
    this.settle();
    const { charge, move } = this.player;
    if (cast) {
      this.cast(move!, charge);
    } else {
      clearTimeout(this.landing);
      this.set({ charge, done: move, landed: move });
    }
    if (await this.sleep(this.unlockAt - this.now(), run)) this.finish();
  }

  private start(): number {
    this.set({ busy: true });
    return ++this.run;
  }

  private finish() {
    this.settle();
    this.set({ busy: false });
  }

  /** False if something else has started meanwhile. */
  private async sleep(ms: number, run: number): Promise<boolean> {
    // Also waits a moment for 0, so whatever starts right after this call counts.
    await (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : null);
    return run === this.run;
  }

  private groups() {
    return groupsOf(this.shown.gems.map(({ gem }) => gem));
  }

  /** Shows that these gems go. `step` counts from 0. */
  private clear(clearing: readonly number[], step: number, ms: number) {
    const strong = this.groups().flatMap(({ cells }) => (cells.length > 3 ? cells : []));
    const cells = clearing.map((cell) => ({
      cell,
      kind: kindOf(this.shown.gems[cell]!.gem),
      strong: strong.includes(cell),
    }));
    const id = (this.shown.burst?.id ?? 0) + 1;
    this.set({ clearing, burst: { id, cells, combo: step + 1, ms } });
  }

  /** The skills of a move are used, and arrive a moment later. */
  private cast(move: Move, charge: readonly number[]) {
    clearTimeout(this.landing);
    // Those of the move before arrive now, if they have not yet.
    this.set({ charge, landed: this.shown.done, done: move });
    this.landing = setTimeout(() => this.set({ landed: move }), FLY_MS);
  }

  private settle() {
    this.set({ gems: this.matching(this.player.board), clearing: [] });
  }

  private exchange(from: number, to: number) {
    const gems = [...this.shown.gems];
    [gems[from], gems[to]] = [gems[to]!, gems[from]!];
    this.set({ gems });
  }

  /** Gems above cleared ones fall down, and new ones come from above the board. */
  private fall({ cleared, board }: Step) {
    const gems: ShownGem[] = [];
    for (let column = 0; column < SIZE; column++) {
      const old = this.shown.gems.filter(
        (_, cell) => columnOf(cell) === column && !cleared.includes(cell),
      );
      const drop = SIZE - old.length;
      for (let row = 0; row < SIZE; row++) {
        const cell = row * SIZE + column;
        const gem = board[cell]!;
        gems[cell] = row < drop ? { id: this.nextId++, gem, drop } : { ...old[row - drop]!, gem };
      }
    }
    this.set({ gems, clearing: [] });
  }

  /** The same gems with other ice, or new ones if the board is another one. */
  private matching(board: Board): readonly ShownGem[] {
    const { gems } = this.shown;
    const same = gems.every(({ gem }, cell) => gem % FROZEN === board[cell]! % FROZEN);
    if (!same) return this.fresh(board);
    return gems.map((shown, cell) => ({ ...shown, gem: board[cell]! }));
  }

  private fresh(board: Board): ShownGem[] {
    return board.map((gem) => ({ id: this.nextId++, gem, drop: 0 }));
  }

  private set(change: Partial<Shown>) {
    this.shown = { ...this.shown, ...change };
    for (const listener of this.listeners) listener();
  }
}

/** The cell next to this one in the direction of a swipe, or null at the edge. */
export function cellTowards(cell: number, x: number, y: number): number | null {
  const [rows, columns] = Math.abs(x) > Math.abs(y) ? [0, Math.sign(x)] : [Math.sign(y), 0];
  const [row, column] = [rowOf(cell) + rows, columnOf(cell) + columns];
  const inside = row >= 0 && row < SIZE && column >= 0 && column < SIZE;
  return inside ? row * SIZE + column : null;
}
