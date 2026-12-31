import { useEffect, useRef, useState } from 'react';
import { Home } from './Home';
import { connectToHub, type Hub, type HubState } from './hub';
import { PlayerBadge } from './PlayerBadge';
import { openRoom, useRoomCode } from './room-route';
import { RoomPage } from './RoomPage';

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
        <p role="status">You are playing in another tab.</p>
        <button type="button" onClick={() => hub.current?.reconnect()}>
          Play here instead
        </button>
      </main>
    );
  }

  return (
    <main>
      <h1>Casual Game Hub</h1>
      <p role="status">Server: {state.status}</p>
      {state.status === 'online' && (
        <>
          <p>
            You are <PlayerBadge player={state.me} />
          </p>
          {code === null ? (
            <Home problem={state.problem} onCreate={() => void createRoom()} />
          ) : (
            <RoomPage
              me={state.me}
              room={state.room?.code === code ? state.room : null}
              problem={state.problem}
              onRetry={() => hub.current?.goTo(code)}
            />
          )}
        </>
      )}
    </main>
  );
}
