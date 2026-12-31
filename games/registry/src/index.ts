import type { GameManifest } from '@hub/game-sdk';
import { manifest as seaBattle } from '@hub/sea-battle/manifest';

/** The only place that lists games, with `server.ts` for their rules and `client.ts` for their screens. */
export const games: readonly GameManifest[] = [seaBattle];
