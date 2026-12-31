import { expect, test } from 'vitest';
import { games } from './index';
import { games as modules } from './server';

test('game ids are unique', () => {
  const ids = games.map((game) => game.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('every listed game has rules, and the other way round', () => {
  expect(modules.map((module) => module.manifest)).toEqual(games);
});
