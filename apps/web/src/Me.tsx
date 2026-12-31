import { useState, type FormEvent } from 'react';
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH, nameSchema, type Player } from '@hub/protocol';
import { PlayerBadge } from './PlayerBadge';

interface Props {
  /** The name the player chose. In a room, others may see it with a number added. */
  chosenName: string;
  player: Player;
  onRename: (name: string) => Promise<boolean>;
}

/** Shows who the player is and lets them change their name. */
export function Me({ chosenName, player, onRename }: Props) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nameSchema.safeParse(new FormData(event.currentTarget).get('name'));
    if (!name.success) {
      setError(`A name has ${MIN_NAME_LENGTH} to ${MAX_NAME_LENGTH} characters.`);
      return;
    }
    const saved = await onRename(name.data);
    setError(saved ? null : 'Your name was not changed. Try again.');
    setEditing(!saved);
  }

  if (!editing) {
    return (
      <p>
        You are <PlayerBadge player={player} />{' '}
        <button type="button" onClick={() => setEditing(true)}>
          Change name
        </button>
      </p>
    );
  }
  return (
    <form onSubmit={(event) => void save(event)}>
      <label>
        Your name <input name="name" defaultValue={chosenName} autoComplete="off" autoFocus />
      </label>{' '}
      <button type="submit">Save</button>{' '}
      <button
        type="button"
        onClick={() => {
          setError(null);
          setEditing(false);
        }}
      >
        Cancel
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
