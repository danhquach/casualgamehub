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
}

export function RoomPage({ me, room, problem, onRetry }: Props) {
  if (problem) {
    return (
      <>
        <Problem code={problem} />
        <button type="button" onClick={onRetry}>
          Try again
        </button>{' '}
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
            {!player.online && ' – offline'}
          </li>
        ))}
      </ul>
      <button type="button" onClick={openHome}>
        Leave room
      </button>
    </>
  );
}
