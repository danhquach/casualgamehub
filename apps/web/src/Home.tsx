import { useState, type FormEvent } from 'react';
import { ROOM_CODE_LENGTH, roomCodeSchema, type ErrorCode } from '@hub/protocol';
import { games } from '@hub/registry';
import { GamePicture } from './GamePicture';
import { Problem } from './Problem';
import { openRoom } from './room-route';
import { Title } from './Title';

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
      <section className="card">
        <Title>Play with friends</Title>
        <button type="button" className="main" onClick={onCreate}>
          Create a room
        </button>
        {problem && <Problem code={problem} />}
        <form className="row" onSubmit={join}>
          <label className="field">
            Room code
            <input name="code" autoComplete="off" autoCapitalize="characters" />
          </label>
          <button type="submit">Join</button>
        </form>
        {invalid && (
          <p role="alert">
            That is not a room code. Codes have {ROOM_CODE_LENGTH} letters and digits.
          </p>
        )}
      </section>
      <section className="card">
        <h2>Games</h2>
        <ul className="games" role="list">
          {games.map(({ id, name, minPlayers: min, maxPlayers: max }) => (
            <li key={id}>
              <GamePicture id={id} />
              {name}, for {min === max ? min : `${min} to ${max}`} players
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
