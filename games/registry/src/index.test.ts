import { expect, test } from 'vitest';
import { pictures, screens } from './client';
import { games } from './index';
import { games as modules } from './server';

const ids = games.map((game) => game.id);

test('game ids are unique', () => {
  expect(new Set(ids).size).toBe(ids.length);
});

test('every listed game has rules, a screen and a picture, and the other way round', () => {
  expect(modules.map((module) => module.manifest)).toEqual(games);
  expect(Object.keys(screens)).toEqual(ids);
  expect(Object.keys(pictures)).toEqual(ids);
  expect(new Set(Object.values(pictures)).size).toBe(ids.length);
});
