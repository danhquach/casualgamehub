import { z } from 'zod';

export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 20;

/** Far more than a name with accents and invisible characters needs. Cleaning longer text is slow. */
const MAX_TYPED_LENGTH = 200;

/** Characters, not UTF-16 units, so an emoji counts as one. */
export function nameLength(name: string): number {
  return [...name].length;
}

/**
 * Removes everything that cannot be seen or that changes the text around it: control and
 * formatting characters, text direction overrides, zero-width characters and blank symbols.
 * This also splits emoji made of several joined ones, and drops Persian and Indic joiners.
 */
export function cleanName(typed: string): string {
  return (
    typed
      // Before removing control characters, so a tab or line break still separates words.
      .replace(/[\p{White_Space}\u{2800}]+/gu, ' ')
      // \p{C} is control, format, private use, unassigned and broken characters.
      .replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u{fffc}\u{13441}\u{13442}]/gu, '')
      .normalize('NFC')
      // Accents need a letter, and piles of them cover the lines above and below. Three in a
      // row is normal in some scripts, such as Devanagari.
      .replace(/(^|\s)\p{M}+/gu, '$1')
      .replace(/(\p{M}{3})\p{M}+/gu, '$1')
      .replace(/ {2,}/g, ' ')
      .trim()
  );
}

/** What a player types as their name. Gives the clean name. */
export const nameSchema = z
  .string()
  .max(MAX_TYPED_LENGTH)
  .transform(cleanName)
  .refine((name) => {
    const length = nameLength(name);
    return length >= MIN_NAME_LENGTH && length <= MAX_NAME_LENGTH;
  });
