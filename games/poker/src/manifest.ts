import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'poker',
  name: 'Poker',
  minPlayers: 2,
  maxPlayers: 8,
  settings: {},
} as const satisfies GameManifest;
