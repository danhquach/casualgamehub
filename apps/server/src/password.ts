import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** All that is kept of a password. */
export interface PasswordHash {
  salt: Buffer;
  hash: Buffer;
}

/** About 10 ms. Nothing else runs meanwhile, so callers limit how often they do this. */
const hashWith = (salt: Buffer, password: string) => scryptSync(password, salt, 32, { N: 4096 });

export function hashPassword(password: string): PasswordHash {
  const salt = randomBytes(16);
  return { salt, hash: hashWith(salt, password) };
}

export function isPassword(password: string, { salt, hash }: PasswordHash): boolean {
  return timingSafeEqual(hashWith(salt, password), hash);
}
