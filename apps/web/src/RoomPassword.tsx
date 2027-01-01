import { useState, type FormEvent } from 'react';
import type { ErrorCode } from '@hub/protocol';
import { PasswordField, typedPassword } from './PasswordField';
import { Problem } from './Problem';
import { openHome } from './room-route';
import { Title } from './Title';

interface EnterProps {
  /** Gives what is wrong, or null. */
  onEnter: (password: string) => Promise<ErrorCode | null>;
}

/** Instead of the room, for someone who has to know its password. */
export function EnterPassword({ onEnter }: EnterProps) {
  const [problem, setProblem] = useState<ErrorCode | null>(null);
  /** Counts the tries, so the same problem is read aloud again. */
  const [tries, setTries] = useState(0);

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = typedPassword(event.currentTarget);
    setProblem(password === null ? 'wrong_password' : await onEnter(password));
    setTries((count) => count + 1);
  }

  return (
    <section className="card">
      <Title>This room has a password</Title>
      <p>Ask the host for it.</p>
      <form className="row" onSubmit={(event) => void enter(event)}>
        <PasswordField label="Password" required />
        <button type="submit" className="main">
          Join
        </button>
        <button type="button" onClick={openHome}>
          Back to home
        </button>
      </form>
      {problem && <Problem key={tries} code={problem} />}
    </section>
  );
}

interface SettingProps {
  locked: boolean;
  isHost: boolean;
  /** Null removes it. False if that failed. */
  onSet: (password: string | null) => Promise<boolean>;
}

/** Says whether the room has a password. The host can set, change and remove it. */
export function PasswordSetting({ locked, isHost, onSet }: SettingProps) {
  const [editing, setEditing] = useState(false);
  /** Counts how often something was changed or cancelled. */
  const [edits, setEdits] = useState(0);
  const [failed, setFailed] = useState(false);

  async function set(password: string | null) {
    setFailed(false);
    if (await onSet(password)) close();
    else setFailed(true);
  }

  function close() {
    setFailed(false);
    setEditing(false);
    setEdits((count) => count + 1);
  }

  if (!isHost) return locked && <p className="muted">New players need the password.</p>;
  return (
    <div className="stack">
      <p className="muted" aria-live="polite">
        {locked ? 'New players need the password.' : 'Everyone can join this room.'}
      </p>
      {editing ? (
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            const password = typedPassword(event.currentTarget);
            if (password !== null) void set(password);
          }}
        >
          <PasswordField label="New password" autoFocus required />
          <button type="submit" className="main">
            Save
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="row">
          {/* Gets the focus back after editing or removing. */}
          <button
            key={edits}
            type="button"
            autoFocus={edits > 0}
            onClick={() => setEditing(true)}
          >
            {locked ? 'Change password' : 'Set a password'}
          </button>
          {locked && (
            <button type="button" onClick={() => void set(null)}>
              Remove password
            </button>
          )}
        </div>
      )}
      {failed && <p role="alert">The password was not changed. Try again.</p>}
    </div>
  );
}
