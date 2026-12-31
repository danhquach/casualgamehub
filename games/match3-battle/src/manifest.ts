import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'match3-battle',
  name: 'Match-3 Battle',
  minPlayers: 2,
  maxPlayers: 2,
  settings: {
    health: {
      label: 'Health',
      options: [
        { value: 100, label: '100' },
        { value: 150, label: '150' },
        { value: 200, label: '200' },
      ],
      default: 100,
    },
    minutes: {
      label: 'Time limit',
      options: [
        { value: 2, label: '2 minutes' },
        { value: 3, label: '3 minutes' },
        { value: 5, label: '5 minutes' },
      ],
      default: 3,
    },
  },
} as const satisfies GameManifest;
