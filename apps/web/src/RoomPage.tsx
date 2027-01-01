import { startTransition, useOptimistic, useRef, useState } from 'react';
import {
  MAX_ROOM_PLAYERS,
  type ErrorCode,
  type Player,
  type Room,
  type RoomPlayer,
} from '@hub/protocol';
import { games } from '@hub/registry';
import { CopyLink } from './CopyLink';
import { GamePicker } from './GamePicker';
import type { Hub, MatchView } from './hub';
import { MatchCard } from './MatchCard';
import { PlayerBadge } from './PlayerBadge';
import { Problem } from './Problem';
import { EnterPassword, PasswordSetting } from './RoomPassword';
import { openGame, openHome, roomLink } from './room-route';
import { Title } from './Title';

interface Props {
  me: Player;
  /** Null until the server has let the player in. */
  room: Room | null;
  view: MatchView | null;
  problem: ErrorCode | null;
  /** False while the connection is down. */
  online: boolean;
  onRetry: () => void;
  hub: Pick<
    Hub,
    | 'addBot'
    | 'kick'
    | 'enterPassword'
    | 'setPassword'
    | 'chooseGame'
    | 'startMatch'
    | 'setWatching'
    | 'act'
    | 'now'
  >;
}

export function RoomPage({ me, room, view, problem, online, onRetry, hub }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const [kickFailed, setKickFailed] = useState(false);
  const [addFailed, setAddFailed] = useState(false);

  async function kick({ playerId, name, bot }: RoomPlayer) {
    if (!bot && !confirm(`Remove ${name} from the room? They will not be able to come back.`)) return;
    const kicked = await hub.kick(playerId);
    setKickFailed(!kicked);
    // The button is gone, and the focus with it.
    if (kicked) list.current?.focus();
  }

  // The keys make each screen a new one, whose title takes the focus.
  if (problem === 'password_needed') {
    return <EnterPassword key="password" onEnter={hub.enterPassword} />;
  }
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
  const { match, game, players } = room;
  const running = match?.status === 'playing';
  const manifest = games.find(({ id }) => id === game?.id);
  const seated = players.filter((player) => player.online && !player.watching).length;
  const roomForBot =
    manifest && seated < manifest.maxPlayers && players.length < MAX_ROOM_PLAYERS;
  const watching = players.some((player) => player.playerId === me.playerId && player.watching);
  return (
    <>
      {match && game && (
        <MatchCard
          key={match.matchId}
          {...{ me, isHost, match, online, players }}
          chosen={game}
          view={view?.matchId === match.matchId ? view : null}
          onAct={hub.act}
          now={hub.now}
          onRematch={hub.startMatch}
          onChangeGame={() => hub.chooseGame(null)}
        />
      )}
      <section key="room" className="card">
        <Title>Room {room.code}</Title>
        <CopyLink link={roomLink(room.code)} />
        <PasswordSetting {...{ isHost }} locked={room.locked} onSet={hub.setPassword} />
        {/* The role is for Safari, which drops it from a list without bullets. */}
        <ul className="players" role="list" aria-label="Players" ref={list} tabIndex={-1}>
          {players.map((player) => (
            <li key={player.playerId} className="row">
              <PlayerBadge player={player} />{' '}
              {player.playerId === me.playerId && <span className="tag">you</span>}{' '}
              {player.playerId === room.hostId && <span className="tag">host</span>}{' '}
              {player.bot ? (
                <span className="tag">bot</span>
              ) : player.online ? (
                <span className="tag online">online</span>
              ) : (
                <span className="tag">offline</span>
              )}{' '}
              {player.watching && <span className="tag">watching</span>}{' '}
              {isHost && player.playerId !== me.playerId && !(player.bot && running) && (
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
        {manifest?.botNote && players.some(({ bot }) => bot) && (
          <p className="muted">{manifest.botNote}</p>
        )}
        {isHost && !running && manifest && (
          // Not `disabled`: that would take the focus away when the last place is taken.
          <button
            type="button"
            className="add-bot"
            aria-disabled={!roomForBot}
            onClick={() =>
              roomForBot && void hub.addBot().then((added) => setAddFailed(!added))
            }
          >
            {roomForBot ? 'Add a bot' : 'No place for another bot'}
          </button>
        )}
        {addFailed && isHost && <p role="alert">The bot was not added. Try again.</p>}
        <WatchToggle watching={watching} onChange={hub.setWatching} />
        <button type="button" onClick={() => (game ? openGame(game.id) : openHome())}>
          Leave room
        </button>
      </section>
      {!match && (
        <GamePicker
          {...{ isHost, players }}
          chosen={game}
          onChoose={hub.chooseGame}
          onStart={hub.startMatch}
        />
      )}
    </>
  );
}

interface WatchToggleProps {
  watching: boolean;
  onChange: (watching: boolean) => Promise<boolean>;
}

function WatchToggle({ watching, onChange }: WatchToggleProps) {
  // Changes at once, and goes back if the server did not accept it.
  const [shown, setShown] = useOptimistic(watching);
  return (
    <label className="row">
      <input
        type="checkbox"
        checked={shown}
        onChange={() =>
          startTransition(async () => {
            setShown(!shown);
            await onChange(!shown);
          })
        }
      />
      Only watch
    </label>
  );
}
