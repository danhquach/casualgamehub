import type { SeatId } from '@hub/game-sdk';
import { GRID_SIZE, SHIPS } from '../fleet.ts';
import { MAX_MISSED_TURNS, type View } from '../view.ts';

export const COLUMNS = [...'ABCDEFGHIJ'];

/** For example "B4". */
export function cellName(cell: number): string {
  return `${COLUMNS[cell % GRID_SIZE]}${Math.floor(cell / GRID_SIZE) + 1}`;
}

/** The last shot, seen by `mySeat`. */
export function lastShotText({ lastShot }: View, mySeat: SeatId | null, nameOf: NameOf): string {
  if (!lastShot) return '';
  const { by, cell, hit, sunkShip } = lastShot;
  const result = sunkShip !== null ? `sank the ${SHIPS[sunkShip]!.name}` : hit ? 'hit' : 'missed';
  return `${by === mySeat ? 'You' : nameOf(by)} shot at ${cellName(cell)} and ${result}.`;
}

/** What happens now, seen by `mySeat`. */
export function statusText(view: View, mySeat: SeatId | null, nameOf: NameOf): string {
  const { phase, boards, turn, winner, end } = view;
  if (phase === 'placing') {
    const late = (Object.keys(boards) as SeatId[]).filter((seat) => !boards[seat]!.ready);
    if (late.some((seat) => seat === mySeat)) return 'Place your ships.';
    return `Waiting for ${late.map(nameOf).join(' and ')} to place the ships.`;
  }
  if (turn) return turn === mySeat ? 'Your turn. Choose a cell to shoot at.' : `${nameOf(turn)}'s turn.`;
  const loser = (Object.keys(boards) as SeatId[]).find((seat) => seat !== winner)!;
  const mine = loser === mySeat;
  if (end === 'sunk') return `${mine ? 'Your' : `${nameOf(loser)}'s`} ships are all sunk.`;
  if (end === 'left') return `${nameOf(loser)} left.`;
  return `${mine ? 'You' : nameOf(loser)} let ${MAX_MISSED_TURNS} turns pass.`;
}

/** Shown to a player who let turns pass, before that loses the match. */
export function missedText({ phase, boards }: View, mySeat: SeatId | null): string {
  const missed = mySeat && phase === 'playing' ? boards[mySeat]!.missed : 0;
  if (!missed) return '';
  const turns = `${missed} ${missed === 1 ? 'turn' : 'turns in a row'}`;
  return `You let ${turns} pass. At ${MAX_MISSED_TURNS} in a row you lose.`;
}

/** For example "1:05". */
export function timeText(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

type NameOf = (seat: SeatId) => string;
