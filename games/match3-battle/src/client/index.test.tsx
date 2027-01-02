import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { FROZEN } from '../board';
import type { Move, PlayerView, View } from '../view';
import { lookOf } from './Impact';
import Match3Battle from './index';
import { cellText, chargeText, endText, iceText, moveText, skillsOf } from './text';

const [A, B]: [SeatId, SeatId] = ['seat-1', 'seat-2'];
const board = Array.from({ length: 64 }, (_, cell) => (2 * Math.floor(cell / 8) + (cell % 8)) % 5);
const move: Move = {
  id: 1,
  from: 0,
  to: 1,
  steps: [{ cleared: [0], board }],
  replaced: false,
  skills: [],
};
const use = { damage: 0, blocked: 0, frozen: 0, defence: 0, health: 0 };
const player = (seat: SeatId): PlayerView => {
  const charge = [7, 0, 0, 0, 3];
  return { seat, health: 60, defence: 12, charge, damage: 0, board, readyAt: 0, move: null };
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
      holdResult={() => {}}
      setResultLook={() => {}}
    />,
  );

test('a player has one board to play on, a spectator has none', () => {
  const mine = render(B);
  expect(mine.match(/role="gridcell"/g)).toHaveLength(64);
  expect(mine.match(/role="img" aria-label="Gems/g)).toHaveLength(1);
  const watching = render(null);
  expect(watching).not.toContain('role="gridcell"');
  expect(watching.match(/role="img" aria-label="Gems/g)).toHaveLength(2);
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

test('little health stands out with more than a colour', () => {
  const withHealth = (health: number) =>
    render(A, { players: [{ ...player(A), health }, { ...player(B), health: 100 }] });
  expect(withHealth(31)).toContain('31 of 100 health, 12 defence');
  expect(withHealth(31)).not.toContain('⚠️');
  expect(withHealth(30)).toContain('⚠️');
});

test('cells and ice in words', () => {
  expect(cellText(1, 0)).toBe('metal, row 1, column 1');
  expect(cellText(4 + FROZEN, 63)).toBe('wood, frozen, row 8, column 8');
  expect(iceText(board)).toBe('no ice');
  expect(iceText(board.with(3, FROZEN))).toBe('1 frozen');
});

test('what a move did', () => {
  expect(moveText(move)).toBe('Charged.');
  const skills: Move['skills'] = [
    { ...use, kind: 'fire', damage: 12, blocked: 4 },
    { ...use, kind: 'ice', damage: 10, frozen: 3 },
    { ...use, kind: 'earth', defence: 12 },
    { ...use, kind: 'wood' },
  ];
  expect(moveText({ ...move, skills, replaced: true, steps: [...move.steps, ...move.steps] })).toBe(
    'Fire: 12 damage, 4 blocked. Ice: 10 damage, froze 3. Earth: +12 defence. ' +
      'Wood: no effect. Combo of 2. New board.',
  );
});

test('the charge of both players is there in words', () => {
  const words = 'fire 70%, metal 0%, ice 0%, earth 0%, wood 30%';
  expect(chargeText(player(A).charge)).toBe(words);
  for (const seat of [A, null]) {
    expect(render(seat).split(`role="img" aria-label="Skills: ${words}"`)).toHaveLength(3);
  }
});

const skills: Move['skills'] = [
  { ...use, kind: 'metal', damage: 12 },
  { ...use, kind: 'wood', health: 9 },
];

test('attacks are for the other player, the rest is for the own one', () => {
  const kinds = (attacks: boolean) => skillsOf({ ...move, skills }, attacks).map(({ kind }) => kind);
  expect(kinds(true)).toEqual(['metal']);
  expect(kinds(false)).toEqual(['wood']);
  expect(skillsOf(null, true)).toEqual([]);
});

test('skills are read aloud, for players and spectators, but not shown again after a reload', () => {
  const players: View['players'] = [{ ...player(A), move: { ...move, skills } }, player(B)];
  const effect = 'Metal: 12 damage. Wood: +9 health.';
  expect(render(A, { players })).toContain(`${effect} The opponent has 60 health.`);
  for (const seat of [B, null]) {
    const html = render(seat, { players });
    expect(html).toContain(`seat-1&lt;/b&gt; used ${effect}`);
    expect(html).not.toContain('<p class="metal">');
    expect(html).not.toContain('used"');
  }
  const charged: View['players'] = [{ ...player(A), move }, player(B)];
  expect(render(B, { players: charged })).not.toContain('/b&gt; used');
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

test('what skills did has a look for each', () => {
  const nothing = { kind: 'fire', damage: 0, blocked: 0, frozen: 0, defence: 0, health: 0 } as const;
  const looks = [
    { damage: 9 },
    { damage: 9, blocked: 3 },
    { blocked: 9 },
    { damage: 9, frozen: 3 },
    { defence: 9 },
    { health: 9 },
    {},
  ].map((use) => lookOf({ ...nothing, ...use }));
  expect(looks).toEqual(['hurt', 'hurt', 'blocked', 'frozen', 'shielded', 'healed', 'nothing']);
});
