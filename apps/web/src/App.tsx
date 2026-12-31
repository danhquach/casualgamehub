import { useEffect, useRef, useState } from 'react';
import { Home } from './Home';
import { connectToHub, type Hub, type HubState } from './hub';
import { Me } from './Me';
import { openRoom, useRoomCode } from './room-route';
import { RoomPage } from './RoomPage';

const statusText = {
  connecting: 'Connecting to the server…',
  offline: 'The server cannot be reached. Trying again…',
  online: 'Server: online',
  reconnecting: 'Connection lost. Reconnecting…',
};

/** A fieldset without the browser's border and spacing. */
const plain = { border: 0, margin: 0, padding: 0, minWidth: 0 };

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
  const room = 'room' in state && state.room?.code === code ? state.room : null;

  return (
    <main>
      <h1>Casual Game Hub</h1>
      <p role="status">{statusText[state.status]}</p>
      {'me' in state && (
        // Disables everything in it, and keeps text the player is typing.
        <fieldset disabled={state.status === 'reconnecting'} style={plain}>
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
              problem={state.problem}
              onRetry={() => hub.current?.goTo(code)}
              onKick={async (playerId) => (await hub.current?.kick(playerId)) ?? false}
            />
          )}
        </fieldset>
      )}
    </main>
  );
}
