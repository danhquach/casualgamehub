import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import type { Rng } from './game.ts';

/** Nobody can predict this one. For real matches. */
export function strongRng(): Rng {
  return stream(randomBytes(32));
}

/** Gives the same numbers for the same seed. For tests. */
export function seededRng(seed: string): Rng {
  return stream(createHash('sha256').update(seed).digest());
}

/**
 * The key stream of AES-256 in counter mode. The counter may start at zero: nothing is encrypted,
 * and each key is used for one stream.
 */
function stream(key: Buffer): Rng {
  const cipher = createCipheriv('aes-256-ctr', key, Buffer.alloc(16));
  const zeros = Buffer.alloc(256);
  let bytes = Buffer.alloc(0);
  let used = 0;

  function uint32(): number {
    if (used === bytes.length) {
      bytes = cipher.update(zeros);
      used = 0;
    }
    used += 4;
    return bytes.readUInt32LE(used - 4);
  }

  return {
    int(max) {
      if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) {
        throw new RangeError(`${max} is not a whole number from 1 to 2^32`);
      }
      // Numbers past the last full group would make the small results more likely.
      const limit = 2 ** 32 - (2 ** 32 % max);
      let value: number;
      do value = uint32();
      while (value >= limit);
      return value % max;
    },
  };
}
