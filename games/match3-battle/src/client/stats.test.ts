import { expect, test } from 'vitest';
import type { Move, PlayerView, SkillUse } from '../view';
import type { Shown } from './show';
import { shownStats } from './stats';

const nothing = { damage: 0, blocked: 0, frozen: 0, defence: 0, health: 0 };
const move = (...skills: Partial<SkillUse>[]): Move => ({
  id: 4,
  from: 0,
  to: 1,
  steps: [],
  replaced: false,
  skills: skills.map((use) => ({ ...nothing, kind: 'fire', ...use })),
});
const player = (change: Partial<PlayerView>): PlayerView => ({
  seat: 'seat-1',
  ready: true,
  health: 50,
  defence: 10,
  charge: [0, 0, 0, 0, 0],
  damage: 0,
  board: [],
  readyAt: 0,
  move: null,
  ...change,
});
const there = { done: move(), landed: move() };
const before = { ...move(), id: 3 };
const under = { done: before, landed: before };

test('an attack counts on the screen when it arrives', () => {
  const other = player({ move: move({ damage: 12, blocked: 4 }, { damage: 10 }) });
  expect(shownStats(player({}), other, there, under, 100)).toEqual({ health: 72, defence: 14 });
  expect(shownStats(player({}), other, there, there, 100)).toEqual({ health: 50, defence: 10 });
});

test('so do health and defence of the own skills', () => {
  const me = player({ move: move({ health: 12 }, { defence: 9 }) });
  expect(shownStats(me, player({}), under, there, 100)).toEqual({ health: 38, defence: 1 });
  expect(shownStats(me, player({}), there, there, 100)).toEqual({ health: 50, defence: 10 });
});

test('never shows less than nothing or more than there can be', () => {
  const other = player({ move: move({ damage: 90, blocked: 30 }) });
  expect(shownStats(player({}), other, there, under, 100)).toEqual({ health: 100, defence: 30 });
  const me = player({ move: move({ health: 60, defence: 20 }) });
  expect(shownStats(me, player({}), under, there, 100)).toEqual({ health: 0, defence: 0 });
});

test('a move that still flies when the next one comes counts later, too', () => {
  const last = move({ damage: 5 });
  const other = player({ move: { ...move({ damage: 20 }), id: 5 } });
  const at = (theirs: Pick<Shown, 'done' | 'landed'>) =>
    shownStats(player({}), other, there, theirs, 100).health;
  expect(at({ done: last, landed: before })).toBe(75);
  expect(at({ done: last, landed: last })).toBe(70);
  // Not twice once it is the last one that was shown.
  expect(at({ done: other.move, landed: last })).toBe(70);
  expect(at({ done: other.move, landed: other.move })).toBe(50);
});
