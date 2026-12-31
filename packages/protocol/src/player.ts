import { z } from 'zod';
import { MAX_NAME_LENGTH } from './name.ts';

export const COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'brown',
  'gray',
] as const;

export const AVATARS = [
  'badger',
  'bear',
  'camel',
  'cat',
  'crab',
  'dolphin',
  'duck',
  'eagle',
  'fox',
  'frog',
  'hedgehog',
  'koala',
  'lion',
  'llama',
  'octopus',
  'otter',
  'owl',
  'panda',
  'penguin',
  'rabbit',
  'sloth',
  'tiger',
  'turtle',
  'whale',
] as const;

/** What everyone may know about a player. Never add anything secret here. */
export const playerSchema = z.strictObject({
  playerId: z.uuid(),
  /** Already cleaned by the server. The limit is in UTF-16 units, at most two per character. */
  name: z
    .string()
    .min(1)
    .max(2 * MAX_NAME_LENGTH),
  color: z.enum(COLORS),
  avatar: z.enum(AVATARS),
});

/** 128 random bits as base64url. Whoever has it is the player, so it goes to nobody else. */
export const tokenSchema = z.string().regex(/^[\w-]{22}$/);

export type Player = z.infer<typeof playerSchema>;
export type Color = Player['color'];
export type Avatar = Player['avatar'];
