import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const started: string[] = [];
let state = 'suspended';
let handlers: Record<string, () => void> = {};
let stored: Record<string, string> = {};

class Node {
  gain = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  constructor(_context: unknown, options: { type?: string }) {
    if (options.type && options.type !== 'lowpass') started.push(options.type);
  }
  connect = (to: unknown) => to;
  start = vi.fn();
  stop = vi.fn();
}

beforeEach(() => {
  vi.resetModules();
  started.length = 0;
  state = 'suspended';
  handlers = {};
  stored = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
  });
  vi.stubGlobal('addEventListener', (name: string, run: () => void) => (handlers[name] = run));
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      destination = {};
      get state() {
        return state;
      }
      resume = () => {
        state = 'running';
        return Promise.resolve();
      };
    },
  );
  for (const name of ['OscillatorNode', 'BiquadFilterNode', 'GainNode']) vi.stubGlobal(name, Node);
});
afterEach(() => void vi.unstubAllGlobals());

test('plays nothing before the player did something, and then different tunes', async () => {
  const { play, unlockSound } = await import('./sound');
  unlockSound();
  await play('won');
  expect(started).toEqual([]);
  handlers.click!();
  await play('won');
  expect(new Set(started)).toEqual(new Set(['triangle']));
  started.length = 0;
  await play('lost');
  expect(new Set(started)).toEqual(new Set(['sawtooth']));
});

test('plays after the phone stopped the sound in the background', async () => {
  const { play, unlockSound } = await import('./sound');
  unlockSound();
  handlers.pointerup!();
  state = 'interrupted';
  await play('won');
  expect(started).not.toEqual([]);
});

test('a tune that was stopped before it could start stays silent', async () => {
  const { play, stop, unlockSound } = await import('./sound');
  unlockSound();
  handlers.click!();
  const tune = play('won');
  stop();
  await tune;
  expect(started).toEqual([]);
});

test('turning the sound on is enough to hear the next tune', async () => {
  stored['hub.sound'] = 'off';
  const { play, setSound } = await import('./sound');
  setSound(true);
  await play('won');
  expect(started).not.toEqual([]);
});

test('the switch is remembered, and turns everything off', async () => {
  const { play, setSound, soundIsOn, unlockSound } = await import('./sound');
  expect(soundIsOn()).toBe(true);
  unlockSound();
  handlers.keydown!();
  setSound(false);
  await play('won');
  expect(started).toEqual([]);
  vi.resetModules();
  expect((await import('./sound')).soundIsOn()).toBe(false);
});

test.each(['<img src=x>', '', 'null', '{"__proto__":{}}'])('stored text "%s" is only on', async (text) => {
  stored['hub.sound'] = text;
  expect((await import('./sound')).soundIsOn()).toBe(true);
});

test('works without storage and without sound', async () => {
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  vi.stubGlobal('AudioContext', undefined);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { play, setSound, soundIsOn, unlockSound } = await import('./sound');
  unlockSound();
  handlers.click!();
  await Promise.resolve();
  await expect(play('lost')).resolves.toBeUndefined();
  setSound(false);
  expect(soundIsOn()).toBe(false);
  expect(warn).toHaveBeenCalledTimes(2);
});
