import { useEffect, useState } from 'react';
import { HEALTH_PATH } from '@hub/protocol';
import { games } from '@hub/registry';

type ServerStatus = 'connecting' | 'online' | 'offline';

export function App() {
  const [status, setStatus] = useState<ServerStatus>('connecting');

  useEffect(() => {
    const controller = new AbortController();
    fetch(HEALTH_PATH, { signal: controller.signal })
      .then((res) => setStatus(res.ok ? 'online' : 'offline'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('offline');
      });
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Casual Game Hub</h1>
      <p role="status">Server: {status}</p>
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
