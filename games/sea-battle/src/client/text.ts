import type { SeatId } from '@hub/game-sdk';
import { GRID_SIZE, SHIPS } from '../fleet.ts';
import { manifest } from '../manifest.ts';
import { MAX_MISSED_TURNS, type Mode, type View } from '../view.ts';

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
  if (turn) return turnText(view, turn === mySeat ? null : nameOf(turn));
  const loser = (Object.keys(boards) as SeatId[]).find((seat) => seat !== winner)!;
  const mine = loser === mySeat;
  if (end === 'sunk') return `${mine ? 'Your' : `${nameOf(loser)}'s`} ships are all sunk.`;
  if (end === 'left') return `${nameOf(loser)} left.`;
  return `${mine ? 'You' : nameOf(loser)} let ${MAX_MISSED_TURNS} turns pass.`;
}

/** `name` is null for the viewer's own turn. */
function turnText({ mode, shotsLeft, again }: View, name: string | null): string {
  if (mode === 'streak' && again) {
    return name ? `${name} hit and shoots again.` : 'Your turn. You hit, so shoot again.';
  }
  const text = name ? `${name}'s turn.` : 'Your turn. Choose a cell to shoot at.';
  return mode === 'salvo' ? `${text} ${shotsLeft} ${shotsLeft === 1 ? 'shot' : 'shots'} left.` : text;
}

export const modeName = (mode: Mode): string =>
  manifest.settings.mode.options.find(({ value }) => value === mode)!.label;

/** What a turn is in each mode. */
export const MODE_HELP: Readonly<Record<Mode, string>> = {
  classic: 'One shot each turn.',
  salvo:
    'In each turn, you have one shot for every ship you had afloat when it started, so 5 at first. The time is for the whole turn. Shots you do not use in time are lost.',
  streak:
    'After every hit you shoot again, with the full time, also when a ship sinks. A miss ends your turn, and so does waiting too long.',
};

/** Shown to a player who let turns pass, before that loses the match. */
export function missedText({ phase, boards }: View, mySeat: SeatId | null): string {
  const missed = mySeat && phase === 'playing' ? boards[mySeat]!.missed : 0;
  if (!missed) return '';
  const turns = `${missed} ${missed === 1 ? 'turn' : 'turns in a row'}`;
  return `You let ${turns} pass. At ${MAX_MISSED_TURNS} in a row you lose.`;
}

type NameOf = (seat: SeatId) => string;
