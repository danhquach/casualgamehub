import { useEffect, useRef, useState } from 'react';
import { Home } from './Home';
import { connectToHub, type Hub, type HubState } from './hub';
import { Me } from './Me';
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

  // The latest room can be one the player is just leaving.
  const room = state.status === 'online' && state.room?.code === code ? state.room : null;

  return (
    <main>
      <h1>Casual Game Hub</h1>
      <p role="status">Server: {state.status}</p>
      {state.status === 'online' && (
        <>
          <Me
            chosenName={state.me.name}
            player={room?.players.find((p) => p.playerId === state.me.playerId) ?? state.me}
            onRename={async (name) => (await hub.current?.rename(name)) ?? false}
          />
          {code === null ? (
            <Home problem={state.problem} onCreate={() => void createRoom()} />
          ) : (
            <RoomPage
              me={state.me}
              room={room}
              problem={state.problem}
              onRetry={() => hub.current?.goTo(code)}
            />
          )}
        </>
      )}
    </main>
  );
}
