import { expect, test } from 'vitest';
import { games } from './index';

test('game ids are unique', () => {
  const ids = games.map((game) => game.id);
  expect(new Set(ids).size).toBe(ids.length);
});
