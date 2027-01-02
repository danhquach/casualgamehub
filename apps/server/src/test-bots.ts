/**
 * Players for tests of all games over real connections. They know the views and actions of a game
 * only as JSON, like any client, and play badly.
 */

/** The next action of a player, or null if there is nothing to do now. */
type Bot = (view: never, seat: string, now: number) => object | null;

const pick = <T>(items: readonly T[]): T | undefined =>
  items[Math.floor(Math.random() * items.length)];

interface SeaBattleView {
  phase: string;
  turn: string | null;
  boards: Record<string, { ready: boolean; shots: { cell: number }[] }>;
}

function seaBattle({ phase, turn, boards }: SeaBattleView, seat: string) {
  if (phase === 'placing' && !boards[seat]!.ready) {
    const start = Math.random() < 0.5 ? 0 : 1;
    const fleet = [0, 2, 4, 6, 8].map((row) => ({ cell: 10 * row + start, vertical: false }));
    return { type: 'place', fleet };
  }
  if (turn !== seat) return null;
  const [, other] = Object.entries(boards).find(([id]) => id !== seat)!;
  const shot = new Set(other.shots.map(({ cell }) => cell));
  const free = Array.from({ length: 100 }, (_, cell) => cell).filter((cell) => !shot.has(cell));
  return { type: 'shoot', cell: pick(free) };
}

interface WordSpiesView {
  phase: string;
  players: { seat: string; team: string | null; role: string }[];
  cards: { revealed: boolean }[];
  turn: string | null;
}

function wordSpies({ phase, players, cards, turn }: WordSpiesView, seat: string) {
  const index = players.findIndex((player) => player.seat === seat);
  const me = players[index]!;
  if (phase === 'setup') {
    if (!me.team) {
      const team = index % 2 === 0 ? 'sun' : 'moon';
      return { type: 'join', team, role: index < 2 ? 'spymaster' : 'guesser' };
    }
    return index === 0 && players.every(({ team }) => team) ? { type: 'start' } : null;
  }
  if (me.team !== turn) return null;
  // Not a word, so it cannot be one of the cards.
  if (phase === 'clue' && me.role === 'spymaster') return { type: 'clue', word: 'xqz', number: 2 };
  if (phase !== 'guess' || me.role !== 'guesser') return null;
  const hidden = cards.flatMap(({ revealed }, card) => (revealed ? [] : [card]));
  return { type: 'guess', card: pick(hidden) };
}

interface PokerView {
  handNumber: number;
  turn: string | null;
  options: { call: number; raise: { min: number } | null } | null;
}

function poker({ handNumber, turn, options }: PokerView, seat: string) {
  if (turn !== seat || !options) return null;
  const { call, raise } = options;
  if (call === 0) return { type: 'check' };
  // So there is a hand that ends early in every match.
  if (handNumber === 1) return { type: 'fold' };
  if (raise && Math.random() < 0.2) return { type: 'raise', to: raise.min };
  return { type: Math.random() < 0.9 ? 'call' : 'fold' };
}

interface Match3View {
  phase: string;
  players: { seat: string; ready: boolean; board: number[]; readyAt: number }[];
}

function match3Battle({ phase, players }: Match3View, seat: string, now: number) {
  const { board, ready, readyAt } = players.find((player) => player.seat === seat)!;
  if (phase === 'waiting') return ready ? null : { type: 'ready', ready: true };
  if (phase !== 'playing' || now < readyAt) return null;
  const swaps = board.flatMap((_, from) =>
    [from + 1, from + 8]
      .filter((to) => to < 64 && (to === from + 8 || to % 8 !== 0))
      .filter((to) => board[from]! < 6 && board[to]! < 6 && makesLine(board, from, to))
      .map((to) => ({ type: 'swap', from, to })),
  );
  return pick(swaps) ?? null;
}

function makesLine(board: readonly number[], from: number, to: number): boolean {
  const kinds = board
    .with(from, board[to]!)
    .with(to, board[from]!)
    .map((gem) => gem % 6);
  const count = (cell: number, step: number) => {
    let found = 0;
    for (let next = cell + step; kinds[next] === kinds[cell]; next += step) {
      if (Math.abs(step) === 1 && Math.floor(next / 8) !== Math.floor(cell / 8)) break;
      found++;
    }
    return found;
  };
  return [from, to].some(
    (cell) => count(cell, 1) + count(cell, -1) >= 2 || count(cell, 8) + count(cell, -8) >= 2,
  );
}

/** By game id. */
export const bots: Readonly<Record<string, Bot>> = {
  'sea-battle': seaBattle,
  'word-spies': wordSpies,
  poker,
  'match3-battle': match3Battle,
};
