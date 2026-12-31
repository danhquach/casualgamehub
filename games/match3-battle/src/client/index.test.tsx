import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { FROZEN } from '../board';
import type { Move, PlayerView, View } from '../view';
import Match3Battle from './index';
import { cellText, endText, iceText, moveText } from './text';

const [A, B]: [SeatId, SeatId] = ['seat-1', 'seat-2'];
const board = Array.from({ length: 64 }, (_, cell) => (2 * Math.floor(cell / 8) + (cell % 8)) % 6);
const move: Move = {
  id: 1,
  from: 0,
  to: 1,
  steps: [{ cleared: [0], board }],
  replaced: false,
  damage: 8,
  blocked: 0,
  health: 0,
  shield: 0,
  frozen: 0,
};
const player = (seat: SeatId): PlayerView => {
  return { seat, health: 60, shield: 12, damage: 0, board, readyAt: 0, move: null };
};
const view: View = {
  phase: 'playing',
  players: [player(A), player(B)],
  maxHealth: 100,
  endsAt: 1000,
  winner: null,
  end: null,
};
const seats = [A, B].map((id): SeatInfo => {
  return { id, name: `<b>${id}</b>`, avatar: '🦦', color: '#fff', status: 'online' };
});
const render = (mySeat: SeatId | null, change: Partial<View> = {}) =>
  renderToStaticMarkup(
    <Match3Battle
      view={{ ...view, ...change }}
      mySeat={mySeat}
      seats={seats}
      active
      send={() => Promise.resolve({ ok: true })}
      now={() => 0}
    />,
  );

test('a player has one board to play on, a spectator has none', () => {
  const mine = render(B);
  expect(mine.match(/role="gridcell"/g)).toHaveLength(64);
  expect(mine.match(/role="img"/g)).toHaveLength(1);
  const watching = render(null);
  expect(watching).not.toContain('role="gridcell"');
  expect(watching.match(/role="img"/g)).toHaveLength(2);
});

test('names are shown as text', () => {
  const html = render(A);
  expect(html).not.toContain('<b>');
  expect(html).toContain('&lt;b&gt;seat-1&lt;/b&gt;<span class="muted"> (you)');
});

test('nobody can play before the start or after the end', () => {
  expect(render(A)).toContain('aria-disabled="false"');
  expect(render(A, { phase: 'ready' })).toContain('aria-disabled="true"');
  expect(render(A, { phase: 'ready' })).toContain('Starts in: 0:01');
  const over = { phase: 'over', endsAt: null, winner: B, end: 'health' } as const;
  expect(render(A, over)).toContain('aria-disabled="true"');
  expect(render(null, over)).toContain('seat-1&lt;/b&gt; had no health left.');
  expect(render(A, over)).toContain('You had no health left.');
});

test('the own health and ice are said in words', () => {
  const iced = { ...player(A), board: board.with(3, FROZEN) };
  expect(render(A, { players: [iced, player(B)] })).toContain('You have 60 health, 1 frozen.');
  expect(render(null)).not.toContain('You have');
});

test('cells and ice in words', () => {
  expect(cellText(1, 0)).toBe('star, row 1, column 1');
  expect(cellText(4 + FROZEN, 63)).toBe('heart, frozen, row 8, column 8');
  expect(iceText(board)).toBe('no ice');
  expect(iceText(board.with(3, FROZEN))).toBe('1 frozen');
});

test('what a move did', () => {
  expect(moveText(move)).toBe('8 damage.');
  const all = { blocked: 3, health: 5, shield: 6, frozen: 1, replaced: true };
  expect(moveText({ ...move, ...all, steps: [...move.steps, ...move.steps] })).toBe(
    'Combo of 2: 8 damage, 3 blocked, +5 health, +6 shield, froze 1, new board.',
  );
  expect(moveText({ ...move, damage: 0, frozen: 2 })).toBe('Froze 2.');
  expect(moveText({ ...move, damage: 0 })).toBe('No effect.');
});

test('why it ended', () => {
  const text = (end: View['end'], winner: View['winner'] = A) =>
    endText({ ...view, end, winner }, (seat) => (seat === A ? 'Ann' : 'Bob'));
  expect(text('health')).toBe('Bob had no health left.');
  expect(text('left')).toBe('Bob left.');
  expect(text('time')).toContain('Ann had more health');
  expect(text('damage')).toContain('Ann dealt more damage');
  expect(text('draw', null)).toContain('the same damage');
});
