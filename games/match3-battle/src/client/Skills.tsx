import { useState } from 'react';
import { KINDS } from '../board.ts';
import { FULL_CHARGE, type PlayerView } from '../view.ts';
import { Gem } from './Gem.tsx';
import { chargeText, effectText, nameOf, skillsOn } from './text.ts';

/** How full each skill of a player is. A skill that was just used lights up. */
export function Charge({ player: { charge, move } }: { player: PlayerView }) {
  // What happened before this page was opened does not light up.
  const [before] = useState(move?.id);
  return (
    <div className="match3-battle-charge" role="img" aria-label={`Skills: ${chargeText(charge)}`}>
      {KINDS.map((kind, i) => {
        const used = move?.id !== before && move?.skills.some((use) => use.kind === kind);
        return (
          // A new element for each use, so it lights up again.
          <div key={used ? `${kind} ${move!.id}` : kind} className={`${kind} ${used ? 'used' : ''}`}>
            <Gem gem={i} />
            <div className="match3-battle-bar">
              <div style={{ width: `${(charge[i]! / FULL_CHARGE) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Shows for a moment, over the board of `player`, what hit them and what their own skills gave
 * them. All of it is in the texts, too.
 */
export function Effects({ player, other }: { player: PlayerView; other: PlayerView }) {
  const shown = skillsOn(player, other);
  // Not again after a reload.
  const [before] = useState(() => shown.map(({ id }) => id));
  return (
    <div className="match3-battle-effects" aria-hidden>
      {shown
        .filter(({ id }) => !before.includes(id))
        .map(({ id, skills }) => (
          <div key={id}>
            {skills.map((use, i) => (
              <p key={i} className={use.kind}>
                <Gem gem={KINDS.indexOf(use.kind)} /> {nameOf(use.kind)}: {effectText(use)}
              </p>
            ))}
          </div>
        ))}
    </div>
  );
}
