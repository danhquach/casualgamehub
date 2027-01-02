import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { View } from '../view';
import Template from './index';

const A: SeatId = 'seat-1';
const B: SeatId = 'seat-2';
const person = (id: SeatId, name: string): SeatInfo => ({
  id,
  name,
  avatar: '🦦',
  color: '#fff',
  status: 'online',
});

const view: View = {
  highest: 20,
  guesses: [{ by: B, number: 12, hint: 'lower' }],
  players: [
    { seat: A, missed: 0 },
    { seat: B, missed: 2 },
  ],
  turn: A,
  endsAt: 30_000,
};

const render = (mySeat: SeatId | null, change: Partial<View> = {}) =>
  renderToStaticMarkup(
    <Template
      view={{ ...view, ...change }}
      mySeat={mySeat}
      seats={[person(A, 'Ann'), person(B, '<b>Ben</b>')]}
      active
      send={() => Promise.resolve({ ok: true })}
      now={() => 0}
      holdResult={() => {}}
      setResultLook={() => {}}
    />,
  );

test('shows whose turn it is, and the form only to players', () => {
  expect(render(A)).toContain('Your turn.');
  expect(render(B)).toContain('Ann&#x27;s turn.');
  expect(render(B)).toContain('<form');
  expect(render(null)).not.toContain('<form');
  expect(render(A, { turn: null, endsAt: null })).not.toContain('<form');
});

test('shows guesses, with names as text, and reads the last one aloud', () => {
  const guess = '&lt;b&gt;Ben&lt;/b&gt;: 12 ↓ lower';
  expect(render(null)).toContain(`<li>${guess}</li>`);
  expect(render(null)).toContain(`<div aria-live="polite"><p>${guess}</p>`);
});

test('warns a player who misses turns, and tells when they are out', () => {
  expect(render(A)).not.toContain('you missed');
  expect(render(B)).toContain('Turns you missed: 2. At 3 in a row you are out.');
  const out = render(B, { players: [{ seat: A, missed: 0 }] });
  expect(out).toContain('You are out');
  expect(out).not.toContain('<form');
  expect(render(null)).not.toContain('You are out');
});
