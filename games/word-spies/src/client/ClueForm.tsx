import { useState, type ReactNode } from 'react';
import { CLUE_PATTERN, MAX_CLUE_LENGTH, MAX_CLUE_NUMBER } from '../view.ts';

interface Props {
  active: boolean;
  onClue: (word: string, number: number) => void;
  /** Why the last clue was refused. */
  alert: ReactNode;
}

/** Where the spymaster types a clue. */
export function ClueForm({ active, onClue, alert }: Props) {
  const [word, setWord] = useState('');
  const [number, setNumber] = useState(1);
  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault();
        if (active) onClue(word.trim(), number);
      }}
    >
      <label className="field">
        Clue, one word
        <input
          required
          // Spaces around it are taken away.
          pattern={`\\s*${CLUE_PATTERN}\\s*`}
          title="One word with the letters A to Z"
          maxLength={MAX_CLUE_LENGTH}
          autoComplete="off"
          value={word}
          onChange={({ target }) => setWord(target.value)}
        />
      </label>
      <label className="field">
        How many words it is for
        <select value={number} onChange={({ target }) => setNumber(Number(target.value))}>
          {Array.from({ length: MAX_CLUE_NUMBER }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      {/* Above the button: below it, a small phone may not show it. */}
      {alert}
      <button type="submit" className="main" aria-disabled={!active}>
        Give clue
      </button>
    </form>
  );
}
