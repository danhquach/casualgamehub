import { expect, test } from 'vitest';
import { uniqueName } from './unique-name';

test.each<[string, string[], string]>([
  ['Sam', [], 'Sam'],
  ['Sam', ['Alex'], 'Sam'],
  ['Sam', ['Sam'], 'Sam 2'],
  ['Sam', ['Sam', 'Sam 2'], 'Sam 3'],
  ['Sam', ['Sam 2'], 'Sam'],
  ['Sam 2', ['Sam', 'Sam 2'], 'Sam 2 2'],
  ['sam', ['SAM'], 'sam 2'],
])('%s with %j is %s', (name, taken, expected) => {
  expect(uniqueName(name, taken)).toBe(expected);
});

test.each([
  ['Cyrillic letters', 'Sam', '\u{405}\u{430}m'],
  ['full-width letters', 'Sam', '\u{ff33}\u{ff41}\u{ff4d}'],
  ['a Greek letter', 'Dave', 'Da\u{3bd}e'],
  ['another case of Cyrillic letters', '\u{421}\u{430}\u{43c}', '\u{421}\u{410}\u{41c}'],
  ['a capital I for a small L', 'Bill', 'BiIl'],
  ['a one for a small L', 'Bill', 'Bi1l'],
  ['a zero for an O', 'Bob', 'B0b'],
])('a name that looks the same because of %s gets a number', (_, taken, name) => {
  expect(uniqueName(name, [taken])).toBe(`${name} 2`);
  expect(uniqueName(taken, [name])).toBe(`${taken} 2`);
});

test('numbers stay different although some digits look like letters', () => {
  const taken: string[] = [];
  for (let i = 0; i < 16; i++) taken.push(uniqueName('Sam', taken));
  expect(new Set(taken).size).toBe(16);
  expect(taken.at(-1)).toBe('Sam 16');
});

test('the number fits in the length limit', () => {
  const long = 'a'.repeat(20);
  expect(uniqueName(long, [long])).toBe(`${'a'.repeat(18)} 2`);
  const emoji = '\u{1f98a}'.repeat(20);
  expect(uniqueName(emoji, [emoji])).toBe(`${'\u{1f98a}'.repeat(18)} 2`);
});
