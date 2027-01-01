import { useState, type FormEvent } from 'react';
import { ROOM_CODE_LENGTH, roomCodeSchema } from '@hub/protocol';
import { games } from '@hub/registry';
import { playersText } from './game-setup';
import { GamePicture } from './GamePicture';
import { gameHash, openRoom } from './room-route';
import { Title } from './Title';

export function Home() {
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
        <Title>Choose a game</Title>
        <ul className="games" role="list">
          {games.map((game) => (
            <li key={game.id}>
              <a href={gameHash(game.id)}>
                <GamePicture id={game.id} />
                <strong>{game.name}</strong>, for {playersText(game)}
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Join with a code</h2>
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
    </>
  );
}
