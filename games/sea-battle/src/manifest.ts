import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'sea-battle',
  name: 'Sea Battle',
  minPlayers: 2,
  maxPlayers: 2,
  settings: {
    mode: {
      label: 'Mode',
      options: [
        { value: 'classic', label: 'Classic' },
        { value: 'salvo', label: 'Salvo' },
        { value: 'streak', label: 'Streak' },
      ],
      default: 'classic',
    },
    turnSeconds: {
      label: 'Time for each turn',
      options: [
        { value: 30, label: '30 seconds' },
        { value: 60, label: '1 minute' },
        { value: 120, label: '2 minutes' },
      ],
      default: 60,
    },
  },
} as const satisfies GameManifest;
