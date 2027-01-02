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
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nameSchema.safeParse(new FormData(event.currentTarget).get('name'));
    if (!name.success) {
      setError(`A name has ${MIN_NAME_LENGTH} to ${MAX_NAME_LENGTH} characters.`);
      return;
    }
    if (await onRename(name.data)) close();
    else setError('Your name was not changed. Try again.');
  }

  function close() {
    setError(null);
    setEditing(false);
    setEdited(true);
  }

  if (!editing) {
    return (
      <div className="card me">
        <p className="row">
          You are <PlayerBadge player={player} />{' '}
          {/* Gets the focus back after editing. */}
          <button type="button" autoFocus={edited} onClick={() => setEditing(true)}>
            Change name
          </button>
        </p>
      </div>
    );
  }
  return (
    <form className="card" onSubmit={(event) => void save(event)}>
      <div className="row">
        <label className="field">
          Your name
          <input name="name" defaultValue={chosenName} autoComplete="off" autoFocus />
        </label>
        <button type="submit" className="main">
          Save
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
