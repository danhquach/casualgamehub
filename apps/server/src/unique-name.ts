import { MAX_NAME_LENGTH, nameLength } from '@hub/protocol';

/** Common letters and digits that look like a Latin letter. Not complete: Unicode has many more. */
const LOOK_ALIKES = new Map(
  [
    // Cyrillic, upper and lower case.
    ['АВЕКМНОРСТУХІЈЅ', 'abekmhopctyxijs'],
    ['аеорсухіјѕԁһӏԛԝ', 'aeopcyxijsdhiqw'],
    // Greek, upper and lower case.
    ['ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ', 'abezhikmnoptyx'],
    ['ανορυικηγχ', 'avopuiknyx'],
    // Other alphabets and digits. I, l and 1 are one group, and so are O and 0.
    ['ɑɡıօսl1|0', 'agiouiiio'],
  ].flatMap(([from, to]) => [...from!].map((letter, i) => [letter, to![i]!] as const)),
);

/** Two names that share one of these are too easy to mistake for each other. */
function keys(name: string): string[] {
  const letters = name.normalize('NFKC');
  const shapes = [...letters].map((letter) => LOOK_ALIKES.get(letter) ?? letter);
  return [`letters:${letters.toLowerCase()}`, `shapes:${shapes.join('').toLowerCase()}`];
}

/** The name, with a number added if someone already uses it: "Sam", "Sam 2", "Sam 3". */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.flatMap(keys));
  let unique = name;
  for (let n = 2; keys(unique).some((key) => used.has(key)); n++) {
    const suffix = ` ${n}`;
    const base = [...name].slice(0, MAX_NAME_LENGTH - nameLength(suffix));
    unique = base.join('').trimEnd() + suffix;
  }
  return unique;
}
