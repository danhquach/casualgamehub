import type { GameManifest } from '@hub/game-sdk';
import { manifest as match3Battle } from '@hub/match3-battle/manifest';
import { manifest as poker } from '@hub/poker/manifest';
import { manifest as seaBattle } from '@hub/sea-battle/manifest';
import { manifest as wordSpies } from '@hub/word-spies/manifest';

/** The only place that lists games, with `server.ts` for their rules and `client.ts` for their screens. */
export const games: readonly GameManifest[] = [seaBattle, wordSpies, poker, match3Battle];
