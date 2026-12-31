import type { GameModule } from '@hub/game-sdk';

/** The rules of every game in `./index.ts`. Only for the server. */
export const games: readonly GameModule<unknown, unknown, unknown>[] = [];
