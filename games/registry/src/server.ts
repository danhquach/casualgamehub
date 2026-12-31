import type { GameModule } from '@hub/game-sdk';
import { game as match3Battle } from '@hub/match3-battle/server';
import { game as poker } from '@hub/poker/server';
import { game as seaBattle } from '@hub/sea-battle/server';
import { game as wordSpies } from '@hub/word-spies/server';

/** The rules of every game in `index.ts`. Only for the server. */
export const games: readonly GameModule<unknown, unknown, unknown>[] = [
  seaBattle,
  wordSpies,
  poker,
  match3Battle,
];
