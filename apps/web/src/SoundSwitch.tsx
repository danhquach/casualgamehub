import { useState } from 'react';
import { setSound, soundIsOn } from './sound';

/** Turns the sounds on and off, for all matches. */
export function SoundSwitch() {
  const [on, setOn] = useState(soundIsOn);
  return (
    <button
      type="button"
      className="sound"
      aria-label="Sound"
      aria-pressed={on}
      title={on ? 'Sound is on' : 'Sound is off'}
      onClick={() => {
        setSound(!on);
        setOn(!on);
      }}
    >
      <span aria-hidden="true">{on ? '🔊' : '🔇'}</span>
    </button>
  );
}
