import { useRef, useState } from 'react';
import type { ErrorCode, Player, Room } from '@hub/protocol';
import { CopyLink } from './CopyLink';
import { PlayerBadge } from './PlayerBadge';
import { Problem } from './Problem';
import { openHome, roomLink } from './room-route';
import { Title } from './Title';

interface Props {
  me: Player;
  /** Null until the server has let the player in. */
  room: Room | null;
  problem: ErrorCode | null;
  onRetry: () => void;
  onKick: (playerId: string) => Promise<boolean>;
}

export function RoomPage({ me, room, problem, onRetry, onKick }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const [kickFailed, setKickFailed] = useState(false);

  async function kick({ playerId, name }: Player) {
    if (!confirm(`Remove ${name} from the room? They will not be able to come back.`)) return;
    const kicked = await onKick(playerId);
    setKickFailed(!kicked);
    // The button is gone, and the focus with it.
    if (kicked) list.current?.focus();
  }

  // The keys make each screen a new one, whose title takes the focus.
  if (problem) {
    return (
      <section key="problem" className="card">
        <Title>You are not in a room</Title>
        <Problem code={problem} />
        <div className="row">
          {problem !== 'kicked' && (
            <button type="button" className="main" onClick={onRetry}>
              Try again
            </button>
          )}
          <button type="button" onClick={openHome}>
            Back to home
          </button>
        </div>
      </section>
    );
  }
  if (!room) return <p className="card">Joining the room…</p>;

  const isHost = me.playerId === room.hostId;
  return (
    <section key="room" className="card">
      <Title>Room {room.code}</Title>
      <CopyLink link={roomLink(room.code)} />
      {/* The role is for Safari, which drops it from a list without bullets. */}
      <ul className="players" role="list" aria-label="Players" ref={list} tabIndex={-1}>
        {room.players.map((player) => (
          <li key={player.playerId} className="row">
            <PlayerBadge player={player} />{' '}
            {player.playerId === me.playerId && <span className="tag">you</span>}{' '}
            {player.playerId === room.hostId && <span className="tag">host</span>}{' '}
            {player.online ? (
              <span className="tag online">online</span>
            ) : (
              <span className="tag">offline</span>
            )}{' '}
            {isHost && player.playerId !== me.playerId && (
              <button
                type="button"
                aria-label={`Remove ${player.name}`}
                onClick={() => void kick(player)}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {kickFailed && isHost && <p role="alert">The player was not removed. Try again.</p>}
      <button type="button" onClick={openHome}>
        Leave room
      </button>
    </section>
  );
}
