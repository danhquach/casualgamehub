import { randomInt, randomUUID } from 'node:crypto';
import { AVATARS, COLORS, type Avatar, type Player } from '@hub/protocol';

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

/** The first word of the names made here. A name that the player typed is not in it. */
const adjectives = new WeakMap<Player, string>();

/** A player whose name matches their avatar, such as "Brave Otter". */
export function randomPlayer(): Player {
  const avatar = pick(AVATARS);
  const adjective = pick(ADJECTIVES);
  const player = {
    playerId: randomUUID(),
    name: nameFor(adjective, avatar),
    color: pick(COLORS),
    avatar,
  };
  adjectives.set(player, adjective);
  return player;
}

/** A player that says in its name that it is a bot, such as "Bot Otter", so every game shows it. */
export function botPlayer(avatar: Avatar): Player {
  return { playerId: randomUUID(), name: nameFor('Bot', avatar), color: pick(COLORS), avatar };
}

/** The same player as another animal. The name changes with it, unless the player typed it. */
export function withAvatar(player: Player, avatar: Avatar): Player {
  const adjective = adjectives.get(player);
  return { ...player, avatar, name: adjective ? nameFor(adjective, avatar) : player.name };
}

/** One that is not taken. */
export function freeAvatar(taken: ReadonlySet<Avatar>): Avatar {
  return pick(AVATARS.filter((avatar) => !taken.has(avatar)));
}

function nameFor(adjective: string, avatar: Avatar): string {
  return `${adjective} ${avatar.charAt(0).toUpperCase()}${avatar.slice(1)}`;
}

function pick<T>(list: readonly T[]): T {
  return list[randomInt(list.length)]!;
}
