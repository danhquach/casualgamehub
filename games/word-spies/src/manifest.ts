import type { GameManifest } from '@hub/game-sdk';

export const manifest = {
  id: 'word-spies',
  name: 'Word Spies',
  minPlayers: 4,
  maxPlayers: 10,
  botNote:
    'Bots are weak at this game. They understand only clues such as “animal”, and “Initial-B” for words that begin with a B.',
  settings: {
    turnSeconds: {
      label: 'Time for a clue, and for the guesses',
      options: [
        { value: 60, label: '1 minute' },
        { value: 120, label: '2 minutes' },
        { value: 180, label: '3 minutes' },
      ],
      default: 120,
    },
  },
} as const satisfies GameManifest;
