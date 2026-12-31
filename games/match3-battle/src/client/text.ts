import { columnOf, isFrozen, kindOf, rowOf, type Board } from '../board.ts';
import type { Move, View } from '../view.ts';

/** What a player reads or hears about a cell. */
export function cellText(gem: number, cell: number): string {
  const ice = isFrozen(gem) ? ', frozen' : '';
  return `${kindOf(gem)}${ice}, row ${rowOf(cell) + 1}, column ${columnOf(cell) + 1}`;
}

export function iceText(board: Board): string {
  const count = board.filter(isFrozen).length;
  return count === 0 ? 'no ice' : `${count} frozen`;
}

/** What a move did, such as "Combo of 2: 8 damage, froze 2". */
export function moveText(move: Move): string {
  const { steps, damage, blocked, health, shield, frozen, replaced } = move;
  const parts = [
    damage > 0 && `${damage} damage`,
    blocked > 0 && `${blocked} blocked`,
    health > 0 && `+${health} health`,
    shield > 0 && `+${shield} shield`,
    frozen > 0 && `froze ${frozen}`,
    replaced && 'new board',
  ].filter(Boolean);
  // Hearts and shields do nothing when there is no room for more.
  const text = `${parts.join(', ') || 'no effect'}.`;
  if (steps.length > 1) return `Combo of ${steps.length}: ${text}`;
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Why the match ended. `nameOf` can give "You". */
export function endText({ end, winner, players }: View, nameOf: (seat: string) => string): string {
  const loser = players.find(({ seat }) => seat !== winner)!.seat;
  switch (end) {
    case 'health':
      return `${nameOf(loser)} had no health left.`;
    case 'time':
      return `The time is up. ${nameOf(winner!)} had more health.`;
    case 'damage':
      return `The time is up. Both had the same health, but ${nameOf(winner!)} dealt more damage.`;
    case 'draw':
      return 'The time is up. Both had the same health and dealt the same damage.';
    case 'left':
      return `${nameOf(loser)} left.`;
    case null:
      return '';
  }
}
