import { columnOf, isFrozen, KINDS, kindOf, rowOf, type Board, type Kind } from '../board.ts';
import { FULL_CHARGE, SKILLS, type Move, type PlayerView, type SkillUse, type View } from '../view.ts';

/** What a player reads or hears about a cell. */
export function cellText(gem: number, cell: number): string {
  const ice = isFrozen(gem) ? ', frozen' : '';
  return `${kindOf(gem)}${ice}, row ${rowOf(cell) + 1}, column ${columnOf(cell) + 1}`;
}

export function iceText(board: Board): string {
  const count = board.filter(isFrozen).length;
  return count === 0 ? 'no ice' : `${count} frozen`;
}

const NAMES: Readonly<Record<Kind, string>> = {
  fire: 'Fire',
  metal: 'Metal',
  ice: 'Ice',
  earth: 'Earth',
  wood: 'Wood',
};
export const nameOf = (kind: Kind) => NAMES[kind];

/** What a skill did, such as "16 damage, 4 blocked". */
export function effectText({ damage, blocked, frozen, defence, health }: SkillUse): string {
  const parts = [
    damage > 0 && `${damage} damage`,
    blocked > 0 && `${blocked} blocked`,
    frozen > 0 && `froze ${frozen}`,
    defence > 0 && `+${defence} defence`,
    health > 0 && `+${health} health`,
  ].filter(Boolean);
  // Health and defence do nothing when there is no room for more.
  return parts.join(', ') || 'no effect';
}

/** Such as "Fire: 16 damage. Wood: +12 health." */
export function skillsText(skills: readonly SkillUse[]): string {
  return skills.map((use) => `${nameOf(use.kind)}: ${effectText(use)}.`).join(' ');
}

/** The skills of a move that are for the other player, or the ones that are for its own. */
export function skillsOf(move: Move | null, attacks: boolean): SkillUse[] {
  return (move?.skills ?? []).filter(({ kind }) => 'damage' in SKILLS[kind] === attacks);
}

/** What a move did, such as "Fire: 16 damage. Combo of 2." */
export function moveText({ steps, skills, replaced }: Move): string {
  return [
    skillsText(skills) || 'Charged.',
    steps.length > 1 && `Combo of ${steps.length}.`,
    replaced && 'New board.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** How full the skills are, such as "fire 70%, metal 0%". */
export function chargeText(charge: PlayerView['charge']): string {
  return KINDS.map((kind, i) => `${kind} ${(charge[i]! / FULL_CHARGE) * 100}%`).join(', ');
}

/** Who has to get ready, seen by `mySeat`. `playerName` can give "You". */
export function waitText(
  { players }: Pick<View, 'players'>,
  mySeat: string | null,
  playerName: (seat: string) => string,
): string {
  const late = players.filter(({ ready }) => !ready).map(({ seat }) => seat);
  const names = new Intl.ListFormat('en').format(late.filter((seat) => seat !== mySeat).map(playerName));
  if (!late.some((seat) => seat === mySeat)) {
    const waiting = `Waiting for ${names} to be ready.`;
    return mySeat ? `You are ready. ${waiting}` : waiting;
  }
  if (names) return 'The match starts when both players are ready.';
  const other = players.find(({ seat }) => seat !== mySeat)!;
  return `${playerName(other.seat)} is ready. Press Ready to start.`;
}

/** Why the match ended. `nameOf` can give "You". */
export function endText({ end, winner, players }: View, playerName: (seat: string) => string): string {
  const loser = players.find(({ seat }) => seat !== winner)!.seat;
  switch (end) {
    case 'health':
      return `${playerName(loser)} had no health left.`;
    case 'time':
      return `The time is up. ${playerName(winner!)} had more health.`;
    case 'damage':
      return `The time is up. Both had the same health, but ${playerName(winner!)} dealt more damage.`;
    case 'draw':
      return 'The time is up. Both had the same health and dealt the same damage.';
    case 'left':
      return `${playerName(loser)} left.`;
    case null:
      return '';
  }
}
