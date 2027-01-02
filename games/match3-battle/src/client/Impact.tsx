import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { columnOf, KINDS, rowOf, SIZE } from '../board.ts';
import type { PlayerView, SkillUse } from '../view.ts';
import { Gem } from './Gem.tsx';
import { FLY_MS, type Burst, type Shown } from './show.ts';
import { effectText, nameOf, skillsOf } from './text.ts';

/** What shows that something happened. All of it is only for the eye: the texts say it, too. */

export interface Shows {
  /** Of this player. */
  shown: Shown;
  /** Of the other one. */
  otherShown: Shown;
}

/** Skills that reached a player. */
export interface Hit {
  id: string;
  skills: readonly SkillUse[];
}

/** The last ones from each player, without those from before the page was opened. */
export function useHits({ shown, otherShown }: Shows): Hit[] {
  const hits = [
    { id: `from other ${otherShown.landed?.id}`, skills: skillsOf(otherShown.landed, true) },
    { id: `from self ${shown.landed?.id}`, skills: skillsOf(shown.landed, false) },
  ];
  const [before] = useState(() => hits.map(({ id }) => id));
  return hits.filter(({ id, skills }) => skills.length > 0 && !before.includes(id));
}

/** Over the board: where gems were cleared, the combo, and what the skills did. */
export function Impact({ burst, hits }: { burst: Burst | null; hits: readonly Hit[] }) {
  const [before] = useState(burst?.id);
  return (
    <div className="match3-battle-impact" aria-hidden>
      {burst && burst.id !== before && (
        <div key={burst.id}>
          {burst.cells.map(({ cell, kind, strong }) => (
            <i
              key={cell}
              className={`${kind} ${strong || burst.combo > 1 ? 'strong' : ''}`}
              style={{ '--x': columnOf(cell), '--y': rowOf(cell) } as CSSProperties}
            />
          ))}
          {burst.combo > 1 && (
            <strong style={{ '--combo': Math.min(burst.combo, 6) } as CSSProperties}>
              ×{burst.combo}
            </strong>
          )}
        </div>
      )}
      {hits.map(({ id, skills }) => (
        <div key={id}>
          {[...new Set(skills.map(lookOf))].map((look) => (
            <div key={look} className={`match3-battle-flash ${look}`} />
          ))}
          <div className="match3-battle-effects">
            {skills.map((use, i) => (
              <p key={i} className={lookOf(use)}>
                <Gem gem={KINDS.indexOf(use.kind)} /> {nameOf(use.kind)}: {effectText(use)}
              </p>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Each of these has its own look. */
export function lookOf({ damage, blocked, frozen, defence, health }: SkillUse): string {
  if (frozen > 0) return 'frozen';
  if (damage > 0) return 'hurt';
  if (blocked > 0) return 'blocked';
  if (health > 0) return 'healed';
  return defence > 0 ? 'shielded' : 'nothing';
}

/** Goes up from a bar when it changes, such as "−16". */
export function Change({ hits, of }: { hits: readonly Hit[]; of: 'health' | 'defence' }) {
  return hits.map(({ id, skills }) => {
    const change = skills.reduce(
      (sum, use) => sum + use[of] - (of === 'health' ? use.damage : use.blocked),
      0,
    );
    if (change === 0) return null;
    return (
      <b key={id} className={change < 0 ? 'less' : 'more'}>
        {change < 0 ? `−${-change}` : `+${change}`}
      </b>
    );
  });
}

type Point = readonly [x: number, y: number];

const middleOf = (element: Element): Point => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};

/** Lets something fly over the screen of the game, between places in it. */
function fly(sky: HTMLElement, look: string, from: Point, to: Point, ms: number) {
  // Nothing moves in a hidden tab, so everything would fly at once when it is back.
  if (document.hidden) return;
  const { left, top } = sky.getBoundingClientRect();
  const thing = document.createElement('i');
  thing.className = look;
  sky.append(thing);
  const at = ([x, y]: Point, scale: number) =>
    `translate(${x - left}px, ${y - top}px) translate(-50%, -50%) scale(${scale})`;
  thing.animate([{ transform: at(from, 1) }, { transform: at(to, 0.6) }], {
    duration: ms,
    easing: 'ease-in',
  }).onfinish = () => thing.remove();
}

/**
 * Charge goes from cleared gems to the skills, and skills go to whom they are for. Who is hit
 * shakes: only what is drawn, so taps and swipes still find the gem.
 */
export function useFlights(
  section: RefObject<HTMLElement | null>,
  sky: RefObject<HTMLElement | null>,
  player: PlayerView,
  shown: Shown,
  still: () => boolean,
) {
  const { burst, done, landed } = shown;
  const last = useRef({ burst: burst?.id, done: done?.id, landed: landed?.id });

  useEffect(() => {
    const [me, over] = [section.current!, sky.current!];
    const other = me.parentElement!.querySelector(`section:not([data-seat='${player.seat}'])`)!;
    const partOf = (whole: Element, part: string) => whole.querySelector(`.match3-battle-${part}`)!;
    const before = last.current;
    last.current = { burst: burst?.id, done: done?.id, landed: landed?.id };
    if (still()) return;

    if (burst && burst.id !== before.burst) {
      const { left, top, width } = partOf(me, 'board').getBoundingClientRect();
      const size = width / SIZE;
      for (const { cell, kind } of burst.cells) {
        const from = [left + (columnOf(cell) + 0.5) * size, top + (rowOf(cell) + 0.5) * size] as const;
        fly(over, kind, from, middleOf(partOf(me, `charge > .${kind}`)), burst.ms * 0.9);
      }
    }
    if (done && done.id !== before.done && done !== landed) {
      for (const use of done.skills) {
        const attack = use.damage + use.blocked + use.frozen > 0;
        const target = attack ? partOf(other, 'board') : partOf(me, 'bars');
        const from = middleOf(partOf(me, `charge > .${use.kind}`));
        fly(over, `${use.kind} skill`, from, middleOf(target), FLY_MS);
      }
    }
    if (landed && landed.id !== before.landed) {
      const damage = landed.skills.reduce((sum, use) => sum + use.damage, 0);
      const blocked = landed.skills.some((use) => use.blocked > 0);
      if (damage === 0 && !blocked) return;
      const by = damage === 0 ? 1 : Math.min(3 + damage / 8, 7);
      const places = [0, -by, by, -by / 2, by / 2, 0];
      const shaking = places.map((x) => ({ transform: `translateX(${x}px)` }));
      for (const part of ['gems', 'bars']) partOf(other, part).animate(shaking, 350);
    }
  }, [section, sky, player.seat, burst, done, landed, still]);
}
