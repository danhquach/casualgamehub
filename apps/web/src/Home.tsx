import { useState, type FormEvent } from 'react';
import { ROOM_CODE_LENGTH, roomCodeSchema, type ErrorCode } from '@hub/protocol';
import { games } from '@hub/registry';
import { Problem } from './Problem';
import { openRoom } from './room-route';

interface Props {
  problem: ErrorCode | null;
  onCreate: () => void;
}

export function Home({ problem, onCreate }: Props) {
  const [invalid, setInvalid] = useState(false);

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('code')).trim();
    const code = roomCodeSchema.safeParse(typed);
    setInvalid(!code.success);
    if (code.success) openRoom(code.data);
  }

  return (
    <>
      <button type="button" onClick={onCreate}>
        Create a room
      </button>
      {problem && <Problem code={problem} />}
      <form onSubmit={join}>
        <label>
          Room code <input name="code" autoComplete="off" autoCapitalize="characters" />
        </label>{' '}
        <button type="submit">Join</button>
        {invalid && (
          <p role="alert">
            That is not a room code. Codes have {ROOM_CODE_LENGTH} letters and digits.
          </p>
        )}
      </form>
      {games.length === 0 ? (
        <p>No games yet.</p>
      ) : (
        <ul>
          {games.map((game) => (
            <li key={game.id}>{game.name}</li>
          ))}
        </ul>
      )}
    </>
  );
}
