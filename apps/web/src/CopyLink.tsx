import { useRef, useState } from 'react';

/** Shows a link with a button that copies it. */
export function CopyLink({ link }: { link: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied.');
    } catch {
      // Not allowed, or not a secure page.
      field.current?.select();
      setMessage('Copy the selected link yourself.');
    }
  }

  return (
    <div>
      <div className="row">
        <label className="field">
          Link to this room
          <input ref={field} readOnly value={link} onFocus={(event) => event.target.select()} />
        </label>
        <button type="button" onClick={() => void copy()}>
          Copy link
        </button>
      </div>
      <p className="muted" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
