import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'poker',
  name: 'Poker',
  minPlayers: 2,
  maxPlayers: 8,
  settings: {
    chips: {
      label: 'Starting chips',
      options: [
        { value: 1000, label: '1,000' },
        { value: 2000, label: '2,000' },
        { value: 5000, label: '5,000' },
      ],
      default: 2000,
    },
    bigBlind: {
      label: 'First blinds',
      options: [
        { value: 20, label: '10 and 20' },
        { value: 50, label: '25 and 50' },
        { value: 100, label: '50 and 100' },
      ],
      default: 20,
    },
    increaseMinutes: {
      label: 'Blinds double',
      options: [
        { value: 5, label: 'every 5 minutes' },
        { value: 10, label: 'every 10 minutes' },
        { value: 20, label: 'every 20 minutes' },
        { value: 0, label: 'never' },
      ],
      default: 10,
    },
    turnSeconds: {
      label: 'Time for each turn',
      options: [
        { value: 20, label: '20 seconds' },
        { value: 30, label: '30 seconds' },
        { value: 60, label: '1 minute' },
      ],
      default: 30,
    },
  },
} as const satisfies GameManifest;
