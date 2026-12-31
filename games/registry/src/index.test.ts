import { expect, test } from 'vitest';
import { screens } from './client';
import { games } from './index';
import { games as modules } from './server';

const ids = games.map((game) => game.id);

test('game ids are unique', () => {
  expect(new Set(ids).size).toBe(ids.length);
});

test('every listed game has rules and a screen, and the other way round', () => {
  expect(modules.map((module) => module.manifest)).toEqual(games);
  expect(Object.keys(screens)).toEqual(ids);
});
