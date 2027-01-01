/** Short sounds, made in the browser, so there are no files to load. The game is complete without. */

export type Tune = 'won' | 'lost' | 'over';

interface Note {
  /** In hertz. */
  pitch: number;
  /** In seconds from the start of the tune. */
  at: number;
  seconds: number;
}

const TUNES: Record<Tune, { wave: OscillatorType; notes: Note[] }> = {
  // A fanfare that ends on a chord.
  won: {
    wave: 'triangle',
    notes: [
      { pitch: 523, at: 0, seconds: 0.15 },
      { pitch: 659, at: 0.15, seconds: 0.15 },
      { pitch: 784, at: 0.3, seconds: 0.15 },
      { pitch: 1047, at: 0.5, seconds: 0.9 },
      { pitch: 784, at: 0.5, seconds: 0.9 },
      { pitch: 659, at: 0.5, seconds: 0.9 },
    ],
  },
  // A trumpet that goes down.
  lost: {
    wave: 'sawtooth',
    notes: [
      { pitch: 294, at: 0, seconds: 0.35 },
      { pitch: 277, at: 0.4, seconds: 0.35 },
      { pitch: 262, at: 0.8, seconds: 0.35 },
      { pitch: 247, at: 1.2, seconds: 1.1 },
    ],
  },
  over: {
    wave: 'triangle',
    notes: [
      { pitch: 440, at: 0, seconds: 0.25 },
      { pitch: 440, at: 0.3, seconds: 0.5 },
    ],
  },
};

const KEY = 'hub.sound';
const LOUDNESS = 0.08;
/** A tune that starts later than this does not fit what is on the screen. */
const TOO_LATE_MS = 1000;

/** Used when the browser blocks storage: the choice then lasts until the page is closed. */
let fallback = true;
let context: AudioContext | undefined;
/** The notes of the tune that plays. */
let playing: OscillatorNode[] = [];
/** Counts the tunes, so one that is not wanted any more does not start. */
let latest = 0;

export function soundIsOn(): boolean {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === null ? fallback : stored !== 'off';
  } catch {
    return fallback;
  }
}

export function setSound(on: boolean): void {
  fallback = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    console.warn('Browser storage is blocked, so your choice of sound will not be remembered');
  }
  if (on) void unlock();
  else stop();
}

/** Browsers only play sound after the player did something, so this waits for that. */
export function unlockSound(): void {
  for (const event of ['pointerup', 'click', 'keydown']) {
    addEventListener(event, () => void unlock(), { capture: true });
  }
}

/** Whether there can be sound now. Phones also stop it while the page is in the background. */
async function unlock(): Promise<boolean> {
  if (!soundIsOn()) return false;
  try {
    context ??= new AudioContext();
    if (context.state !== 'running') await context.resume();
    return true;
  } catch (error) {
    console.warn('This browser plays no sound', error);
    return false;
  }
}

/** Plays a tune, instead of the one before. */
export async function play(tune: Tune): Promise<void> {
  stop();
  const wanted = latest;
  const since = Date.now();
  // Nobody did anything here yet, so there is no sound.
  if (!context || !(await unlock())) return;
  if (wanted !== latest || Date.now() - since > TOO_LATE_MS) return;
  const { wave, notes } = TUNES[tune];
  playing = notes.map((note) => startNote(context!, wave, note));
}

/** Ends the tune that plays. */
export function stop(): void {
  latest++;
  for (const note of playing) note.stop();
  playing = [];
}

function startNote(context: AudioContext, wave: OscillatorType, note: Note): OscillatorNode {
  const start = context.currentTime + note.at;
  const end = start + note.seconds;
  const tone = new OscillatorNode(context, { type: wave, frequency: note.pitch });
  // Takes the edge off, and lets the note start and end without a click.
  const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1800 });
  const volume = new GainNode(context, { gain: 0 });
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(LOUDNESS, start + 0.03);
  volume.gain.linearRampToValueAtTime(0, end);
  tone.connect(filter).connect(volume).connect(context.destination);
  tone.start(start);
  tone.stop(end);
  return tone;
}
