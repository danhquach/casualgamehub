import { lazy } from 'react';
import type { GameClient } from '@hub/game-sdk';

/** The screen of every game in `index.ts`, by id. Each is only loaded when it is played. */
export const screens: Readonly<Record<string, GameClient<never, never>>> = {
  'sea-battle': lazy(() => import('@hub/sea-battle/client')),
  'word-spies': lazy(() => import('@hub/word-spies/client')),
  poker: lazy(() => import('@hub/poker/client')),
  'match3-battle': lazy(() => import('@hub/match3-battle/client')),
};
