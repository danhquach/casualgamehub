import { lazy } from 'react';
import type { GameClient } from '@hub/game-sdk';
import match3Battle from '@hub/match3-battle/picture.webp';
import poker from '@hub/poker/picture.webp';
import seaBattle from '@hub/sea-battle/picture.webp';
import wordSpies from '@hub/word-spies/picture.webp';

/** The screen of every game in `index.ts`, by id. Each is only loaded when it is played. */
export const screens: Readonly<Record<string, GameClient<never, never>>> = {
  'sea-battle': lazy(() => import('@hub/sea-battle/client')),
  'word-spies': lazy(() => import('@hub/word-spies/client')),
  poker: lazy(() => import('@hub/poker/client')),
  'match3-battle': lazy(() => import('@hub/match3-battle/client')),
};

/** The address of the picture of every game, by id. It is 480 by 360 pixels. */
export const pictures: Readonly<Record<string, string>> = {
  'sea-battle': seaBattle,
  'word-spies': wordSpies,
  poker,
  'match3-battle': match3Battle,
};
