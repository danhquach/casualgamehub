import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { FROZEN } from '../board';
import type { Move, PlayerView, View } from '../view';
import { lookOf } from './Impact';
import Match3Battle from './index';
import { readLayout, writeLayout } from './layout';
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
  return { seat, ready: true, health: 60, defence: 12, charge, damage: 0, board, readyAt: 0, move: null };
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

test('before both are ready, everyone sees who is, and only players have a button', () => {
  const waiting = (mySeat: SeatId | null, a: boolean, b: boolean) => {
    const players: View['players'] = [
      { ...player(A), ready: a, board: [] },
      { ...player(B), ready: b, board: [] },
    ];
    return render(mySeat, { phase: 'waiting', endsAt: null, players });
  };
  const nobody = waiting(A, false, false);
  expect(nobody).toContain('The match starts when both players are ready.');
  expect(nobody.match(/Not ready yet/g)).toHaveLength(2);
  expect(nobody).toMatch(/class="main" aria-disabled="false">Ready</);
  expect(nobody).not.toContain('role="timer"');
  expect(nobody).not.toContain('gridcell');
  expect(waiting(A, true, false)).toMatch(/You are ready\. Waiting for [^.]*seat-2[^.]* to be ready\./);
  expect(waiting(A, true, false)).toContain('>Wait, not ready<');
  expect(waiting(A, false, true)).toContain('is ready. Press Ready to start.');
  const watching = waiting(null, false, false);
  expect(watching).toMatch(/Waiting for [^.]*seat-1[^.]* and [^.]*seat-2[^.]* to be ready\./);
  expect(watching).not.toContain('<button');
});

test('a match can end before there are gems', () => {
  const players: View['players'] = [
    { ...player(A), board: [] },
    { ...player(B), ready: false, board: [] },
  ];
  const html = render(A, { phase: 'over', endsAt: null, players, winner: A, end: 'left' });
  expect(html).toContain('seat-2&lt;/b&gt; left.');
  expect(html).not.toMatch(/Not ready yet|<button/);
});

test('only players can choose a layout, and begin with the default', () => {
  const html = render(A);
  expect(html.match(/type="checkbox"/g)).toHaveLength(2);
  expect(html).not.toContain('checked');
  expect(html).toContain('class="match3-battle-players "');
  expect(render(null)).not.toContain('checkbox');
});

test('a saved layout comes back, and anything else gives the default', () => {
  for (const right of [false, true]) {
    for (const large of [false, true]) {
      expect(readLayout(writeLayout({ right, large }))).toEqual({ right, large });
    }
  }
  const wrong = [
    null,
    '',
    'right',
    'RIGHT LARGE',
    'right large ',
    'right\u{200b} large',
    '{"right":true}',
    '{"__proto__":{"right":true}}',
    '<img src=x onerror=alert(1)>',
    'constructor',
    'right large'.repeat(100_000),
  ];
  for (const saved of wrong) expect(readLayout(saved)).toEqual({ right: false, large: false });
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
