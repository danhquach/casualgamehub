import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { spymasterOf, TEAMS, type Role, type Team, type View } from '../view.ts';
import { Sign } from './Sign.tsx';
import { KIND_TEXT, remainingText } from './text.ts';

interface Props {
  view: View;
  mySeat: SeatId | null;
  seats: readonly SeatInfo[];
  /** Null when teams cannot be chosen. */
  onJoin: ((team: Team, role: Role) => void) | null;
}

/** Who is in each team, and in the setup the buttons to join. */
export function Teams({ view, mySeat, seats, onJoin }: Props) {
  const { phase, players, turn, remaining } = view;
  const setup = phase === 'setup';
  const me = players.find(({ seat }) => seat === mySeat);

  const list = (team: Team | null) => (
    <ul>
      {players
        .filter((player) => player.team === team)
        // The spymaster first.
        .sort((a, b) => Number(b.role === 'spymaster') - Number(a.role === 'spymaster'))
        .map(({ seat, role, online }) => {
          const { avatar, name } = seats.find(({ id }) => id === seat)!;
          const notes = [
            role === 'spymaster' && 'spymaster',
            seat === mySeat && 'you',
            !online && 'offline',
          ].filter(Boolean);
          return (
            <li key={seat}>
              <span aria-hidden>{avatar}</span> {name}
              {notes.length > 0 && <span className="muted"> ({notes.join(', ')})</span>}
            </li>
          );
        })}
    </ul>
  );

  const joinButton = (team: Team, role: Role, label: string) => {
    const mine = me?.team === team && me.role === role;
    const taken = role === 'spymaster' && !mine && spymasterOf(players, team)?.online === true;
    return (
      <button
        type="button"
        aria-pressed={mine}
        aria-disabled={!onJoin || taken}
        onClick={() => !taken && !mine && onJoin?.(team, role)}
      >
        {label}
      </button>
    );
  };

  return (
    <>
      <div className="word-spies-teams">
        {TEAMS.map((team) => (
          <section key={team} className={`word-spies-team ${team}`} aria-label={KIND_TEXT[team]}>
            <h3>
              <Sign kind={team} /> {KIND_TEXT[team]}
              {turn === team && <span className="word-spies-turn"> ▶ on turn</span>}
            </h3>
            {!setup && <p>{remainingText(remaining[team])}</p>}
            {list(team)}
            {setup && me && (
              <div className="row">
                {joinButton(team, 'guesser', 'Join as guesser')}
                {joinButton(team, 'spymaster', 'Join as spymaster')}
              </div>
            )}
          </section>
        ))}
      </div>
      {setup && players.some(({ team }) => !team) && (
        <section aria-label="Without a team">
          <h3>Without a team</h3>
          {list(null)}
        </section>
      )}
    </>
  );
}
