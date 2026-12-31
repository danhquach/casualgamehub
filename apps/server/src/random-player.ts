import { randomInt, randomUUID } from 'node:crypto';
import { AVATARS, COLORS, type Player } from '@hub/protocol';

export const ADJECTIVES = [
  'Brave',
  'Bright',
  'Calm',
  'Cheerful',
  'Clever',
  'Cosy',
  'Curious',
  'Daring',
  'Eager',
  'Fancy',
  'Fluffy',
  'Gentle',
  'Happy',
  'Jolly',
  'Kind',
  'Lively',
  'Lucky',
  'Merry',
  'Mighty',
  'Nimble',
  'Patient',
  'Quick',
  'Quiet',
  'Sleepy',
  'Sneaky',
  'Speedy',
  'Sunny',
  'Swift',
  'Witty',
  'Zany',
];

/** A player whose name matches their avatar, such as "Brave Otter". */
export function randomPlayer(): Player {
  const avatar = pick(AVATARS);
  const animal = avatar.charAt(0).toUpperCase() + avatar.slice(1);
  return {
    playerId: randomUUID(),
    name: `${pick(ADJECTIVES)} ${animal}`,
    color: pick(COLORS),
    avatar,
  };
}

function pick<T>(list: readonly T[]): T {
  return list[randomInt(list.length)]!;
}
