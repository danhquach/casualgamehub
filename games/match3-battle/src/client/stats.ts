import { MAX_DEFENCE, type PlayerView, type SkillUse } from '../view.ts';
import type { Shown } from './show.ts';

type Landed = Pick<Shown, 'done' | 'landed'>;

/** Of the last move, and of the one before if that is still flying when the next one comes. */
const onTheirWay = ({ move }: PlayerView, { done, landed }: Landed): readonly SkillUse[] =>
  [...new Map([done, move].map((each) => [each?.id, each])).values()].flatMap((each) =>
    each && each.id > (landed?.id ?? 0) ? each.skills : [],
  );

/**
 * The health and defence on the screen. The server counts a move at once, but it takes a moment to
 * show. So this leaves out what has not arrived yet.
 */
export function shownStats(
  player: PlayerView,
  other: PlayerView,
  mine: Landed,
  theirs: Landed,
  maxHealth: number,
): { health: number; defence: number } {
  let { health, defence } = player;
  for (const use of onTheirWay(other, theirs)) {
    health += use.damage;
    defence += use.blocked;
  }
  for (const use of onTheirWay(player, mine)) {
    health -= use.health;
    defence -= use.defence;
  }
  return { health: within(health, maxHealth), defence: within(defence, MAX_DEFENCE) };
}

const within = (value: number, max: number) => Math.max(0, Math.min(max, value));
