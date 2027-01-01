import { useState } from 'react';
import { KINDS } from '../board.ts';
import { FULL_CHARGE } from '../view.ts';
import { Gem } from './Gem.tsx';
import type { Shown } from './show.ts';
import { chargeText } from './text.ts';

/** How full each skill of a player is. A skill that was just used lights up. */
export function Charge({ shown: { charge, done } }: { shown: Shown }) {
  // What happened before this page was opened does not light up.
  const [before] = useState(done?.id);
  return (
    <div className="match3-battle-charge" role="img" aria-label={`Skills: ${chargeText(charge)}`}>
      {KINDS.map((kind, i) => {
        const used = done?.id !== before && done?.skills.some((use) => use.kind === kind);
        return (
          // A new element for each use, so it lights up again.
          <div key={used ? `${kind} ${done!.id}` : kind} className={`${kind} ${used ? 'used' : ''}`}>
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
