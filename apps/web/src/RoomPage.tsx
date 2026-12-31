import { useState } from 'react';
import type { ErrorCode, Player, Room } from '@hub/protocol';
import { PlayerBadge } from './PlayerBadge';
import { Problem } from './Problem';
import { openHome } from './room-route';

interface Props {
  me: Player;
  /** Null until the server has let the player in. */
  room: Room | null;
  problem: ErrorCode | null;
  onRetry: () => void;
  onKick: (playerId: string) => Promise<boolean>;
}

export function RoomPage({ me, room, problem, onRetry, onKick }: Props) {
  const [kickFailed, setKickFailed] = useState(false);

  async function kick({ playerId, name }: Player) {
    if (!confirm(`Remove ${name} from the room? They will not be able to come back.`)) return;
    setKickFailed(!(await onKick(playerId)));
  }

  if (problem) {
    return (
      <>
        <Problem code={problem} />
        {problem !== 'kicked' && (
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        )}{' '}
        <button type="button" onClick={openHome}>
          Back to home
        </button>
      </>
    );
  }
  if (!room) return <p>Joining the room…</p>;
  return (
    <>
      <h2>Room {room.code}</h2>
      <ul aria-label="Players">
        {room.players.map((player) => (
          <li key={player.playerId}>
            <PlayerBadge player={player} />
            {player.playerId === me.playerId && ' (you)'}
            {player.playerId === room.hostId && ' – host'}
            {!player.online && ' – offline'}
            {me.playerId === room.hostId && player.playerId !== me.playerId && (
              <>
                {' '}
                <button
                  type="button"
                  aria-label={`Remove ${player.name}`}
                  onClick={() => void kick(player)}
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {kickFailed && me.playerId === room.hostId && <p role="alert">The player was not removed. Try again.</p>}
      <button type="button" onClick={openHome}>
        Leave room
      </button>
    </>
  );
}
