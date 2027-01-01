import type { GameManifest } from '@hub/game-sdk';
import type { RoomPlayer } from '@hub/protocol';
import { expect, test } from 'vitest';
import { describeSettings, startProblem } from './game-setup';

const game = (minPlayers: number, maxPlayers: number): GameManifest => ({
  id: 'dots',
  name: 'Dots',
  minPlayers,
  maxPlayers,
  settings: {
    speed: {
      label: 'Speed',
      options: [
        { value: 1, label: 'Slow' },
        { value: 2, label: 'Fast' },
      ],
      default: 1,
    },
  },
});

const player = (change: Partial<RoomPlayer> = {}): RoomPlayer => ({
  playerId: '00000000-0000-4000-8000-000000000001',
  name: 'Brave Otter',
  color: 'teal',
  avatar: 'otter',
  online: true,
  watching: false,
  bot: false,
  ...change,
});

test.each([
  [2, 2, 1, 'Dots is for 2 players. 1 is ready to play. Send the link to a friend, or add a bot.'],
  [2, 2, 2, null],
  [2, 2, 3, 'Dots is for 2 players. 3 are ready to play. Someone has to choose to watch.'],
  [4, 10, 3, 'Dots is for 4 to 10 players. 3 are ready to play. Send the link to a friend, or add a bot.'],
  [4, 10, 10, null],
])('for %i to %i players, %i of them: %s', (min, max, count, problem) => {
  expect(startProblem(game(min, max), Array.from({ length: count }, () => player()))).toBe(problem);
});

test('players who are offline or only watch do not count', () => {
  const players = [player(), player(), player({ online: false }), player({ watching: true })];
  expect(startProblem(game(2, 2), players)).toBeNull();
  expect(startProblem(game(3, 3), players)).toContain('2 are ready');
});

test('settings are described with the names of the options', () => {
  expect(describeSettings(game(2, 2), { id: 'dots', config: { speed: 2 } })).toEqual(['Speed: Fast']);
});
