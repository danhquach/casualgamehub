import { AVATARS, playerSchema } from '@hub/protocol';
import { expect, test } from 'vitest';
import { ADJECTIVES, randomPlayer } from './random-player';

test('a random player is valid and named after their avatar', () => {
  const player = randomPlayer();
  expect(playerSchema.parse(player)).toEqual(player);
  expect(player.name.toLowerCase()).toMatch(new RegExp(`^[a-z]+ ${player.avatar}$`));
});

test('every possible name fits the length limit', () => {
  const longest = (words: readonly string[]) => Math.max(...words.map((word) => word.length));
  expect(longest(ADJECTIVES) + 1 + longest(AVATARS)).toBeLessThanOrEqual(20);
});
