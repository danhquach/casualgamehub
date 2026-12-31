import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'template',
  name: 'Secret Number',
  minPlayers: 2,
  maxPlayers: 4,
  settings: {
    highest: {
      label: 'Highest number',
      options: [
        { value: 20, label: '20' },
        { value: 100, label: '100' },
      ],
      default: 20,
    },
  },
} as const satisfies GameManifest;
