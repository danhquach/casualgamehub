import { useEffect, useRef, useState } from 'react';
import { TimeLeft } from '@hub/game-sdk/ui';
import { ConnectionStatus } from './ConnectionStatus';
import { Home } from './Home';
import { connectToHub, type Hub, type HubState } from './hub';
import { Me } from './Me';
import { openRoom, useRoomCode } from './room-route';
import { RoomPage } from './RoomPage';
import { Title } from './Title';

export function App() {
  const [state, setState] = useState<HubState>({ status: 'connecting' });
  const hub = useRef<Hub>(null);
  const code = useRoomCode();

  useEffect(() => {
    const connection = connectToHub(setState);
    hub.current = connection;
    return () => connection.close();
  }, []);

  // After the effect above, so there is a connection to use.
  useEffect(() => hub.current?.goTo(code), [code]);

  async function createRoom() {
    const created = await hub.current?.createRoom();
    if (created) openRoom(created);
  }

  if (state.status === 'replaced') {
    return (
      <main>
        <h1>Casual Game Hub</h1>
        <div className="card">
          <Title>You are playing in another tab</Title>
          <button type="button" className="main" onClick={() => hub.current?.reconnect()}>
            Play here instead
          </button>
        </div>
      </main>
    );
  }

  if (state.status === 'outdated') {
    return (
      <main>
        <h1>Casual Game Hub</h1>
        <div className="card">
          <Title>{state.lostRoom ? 'Your room is gone' : 'There is a new version'}</Title>
          <p>
            {state.lostRoom && 'The server was restarted with a new version. '}
            Refresh the page to go on. If you still see this afterwards, wait a minute and refresh
            again.
          </p>
          <button type="button" className="main" onClick={() => location.reload()}>
            Refresh
          </button>
        </div>
      </main>
    );
  }

  // The latest room can be one the player is just leaving.
  const room = 'room' in state && state.room?.code === code ? state.room : null;

  return (
    <main>
      <h1>Casual Game Hub</h1>
      <ConnectionStatus key={state.status} status={state.status} />
      {room && 'closesAt' in state && state.closesAt !== null && (
        <section className="card closing">
          <p role="alert">
            The server restarts soon, and this room then ends. Do not reload the page.
          </p>
          <TimeLeft endsAt={state.closesAt} now={Date.now} />
        </section>
      )}
      {'me' in state && (
        // Disables everything in it, and keeps text the player is typing.
        <fieldset disabled={state.status === 'reconnecting'}>
          <Me
            chosenName={state.me.name}
            player={room?.players.find((p) => p.playerId === state.me.playerId) ?? state.me}
            onRename={async (name) => (await hub.current?.rename(name)) ?? false}
          />
          {code === null ? (
            <Home problem={state.problem} onCreate={() => void createRoom()} />
          ) : (
            <RoomPage
              key={code}
              me={state.me}
              room={room}
              view={state.view}
              problem={state.problem}
              online={state.status === 'online'}
              onRetry={() => hub.current?.goTo(code)}
              hub={hub.current!}
            />
          )}
        </fieldset>
      )}
    </main>
  );
}
