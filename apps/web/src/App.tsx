import { useEffect, useRef, useState } from 'react';
import { games } from '@hub/registry';
import { connectToHub, type Hub, type HubState } from './hub';
import { PlayerBadge } from './PlayerBadge';

export function App() {
  const [state, setState] = useState<HubState>({ status: 'connecting' });
  const hub = useRef<Hub>(null);

  useEffect(() => {
    const connection = connectToHub(setState);
    hub.current = connection;
    return () => connection.close();
  }, []);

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
        <p>
          You are <PlayerBadge player={state.me} />
        </p>
      )}
      {games.length === 0 ? (
        <p>No games yet.</p>
      ) : (
        <ul>
          {games.map((game) => (
            <li key={game.id}>{game.name}</li>
          ))}
        </ul>
      )}
    </main>
  );
}
