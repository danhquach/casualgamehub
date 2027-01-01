import { Component, createRef } from 'react';
import type { GameManifest } from '@hub/game-sdk';
import type { ErrorCode, OpenRoom } from '@hub/protocol';
import { playersText } from './game-setup';
import { GamePicture } from './GamePicture';
import { PasswordField, typedPassword } from './PasswordField';
import { Problem } from './Problem';
import { openHome, openRoom } from './room-route';
import { Title } from './Title';

interface Props {
  game: GameManifest;
  /** Null until the server has sent them. */
  rooms: readonly OpenRoom[] | null;
  /** Why a room could not be made. */
  problem: ErrorCode | null;
  onCreate: (password?: string) => void;
}

/** Where players make a room for a game, or find one to join. */
export function GamePage({ game, rooms, problem, onCreate }: Props) {
  return (
    <>
      <section className="card">
        <Title>{game.name}</Title>
        <GamePicture id={game.id} />
        <p>For {playersText(game)}.</p>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate(typedPassword(event.currentTarget) ?? undefined);
          }}
        >
          <PasswordField label="Password (optional)" />
          <button type="submit" className="main">
            Create a room
          </button>
        </form>
        {problem && <Problem code={problem} />}
        <button type="button" onClick={openHome}>
          All games
        </button>
      </section>
      <OpenRooms rooms={rooms} />
    </>
  );
}

type ListProps = Pick<Props, 'rooms'>;

/** A class, because only that can see where the focus is right before a change. */
class OpenRooms extends Component<ListProps> {
  private readonly title = createRef<HTMLHeadingElement>();
  private readonly list = createRef<HTMLUListElement>();

  /** The room whose button has the focus. */
  override getSnapshotBeforeUpdate(): string | null {
    const focused = document.activeElement;
    return this.list.current?.contains(focused) ? focused!.getAttribute('data-code') : null;
  }

  /** When a room moves in the list or goes away, its button loses the focus. */
  override componentDidUpdate(_: ListProps, __: unknown, code: string | null) {
    if (code === null || document.activeElement !== document.body) return;
    const button = this.list.current?.querySelector<HTMLElement>(`[data-code="${code}"]`);
    (button ?? this.title.current)?.focus();
  }

  override render() {
    const { rooms } = this.props;
    return (
      <section className="card">
        <h2 ref={this.title} tabIndex={-1}>
          Open rooms
        </h2>
        {/* Not the list itself: with many rooms, every change would be read aloud. */}
        <p className="muted" aria-live="polite">
          {summary(rooms)}
        </p>
        {rooms && rooms.length > 0 && (
          <ul className="players" role="list" aria-label="Open rooms" ref={this.list}>
            {rooms.map(({ code, host, players, playing, locked }) => (
              <li key={code} className="row">
                <strong className="host">{host}</strong>
                <span className="muted">{code}</span>
                <span className="tag">{players === 1 ? '1 player' : `${players} players`}</span>
                <span className="tag">{playing ? 'playing' : 'waiting'}</span>
                {locked && (
                  <span className="tag">
                    <span aria-hidden>🔒</span> password
                  </span>
                )}
                <button
                  type="button"
                  data-code={code}
                  aria-label={`${playing ? 'Watch' : 'Join'} ${host}, room ${code}${locked ? ', password needed' : ''}`}
                  onClick={() => openRoom(code)}
                >
                  {playing ? 'Watch' : 'Join'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
}

function summary(rooms: readonly OpenRoom[] | null): string {
  if (!rooms) return 'Looking for rooms…';
  if (rooms.length === 0) return 'Nobody has an open room. Create one, and others can join it.';
  return rooms.length === 1 ? 'One room.' : `${rooms.length} rooms.`;
}
