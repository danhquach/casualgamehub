import { describe, expect, test, vi } from 'vitest';
import { cleanName, nameSchema } from './name';

test.each([
  ['spaces around it', '  Sam  ', 'Sam'],
  ['spaces inside', 'Sam \t\n  Lee', 'Sam Lee'],
  ['a no-break space', 'Sam\u{a0}\u{3000}Lee', 'Sam Lee'],
  ['control characters', 'S\u{0}a\u{1b}m\u{7f}', 'Sam'],
  ['zero-width characters', 'S\u{200b}a\u{200d}m\u{feff}\u{2060}', 'Sam'],
  ['a spaced zero-width character', 'Sam \u{200b} Lee', 'Sam Lee'],
  ['text direction overrides', '\u{202e}Sam\u{202c}\u{2066}\u{2069}\u{200f}', 'Sam'],
  ['blank letters', 'S\u{3164}a\u{115f}m\u{2800}', 'Sam'],
  ['tag characters', 'Sam\u{e0041}\u{e007f}', 'Sam'],
  ['a soft hyphen and variation selectors', 'Sa\u{ad}m\u{fe0f}\u{e0100}', 'Sam'],
  ['private use characters', 'Sam\u{e000}\u{f0000}', 'Sam'],
  ['blank hieroglyphs', 'Sam\u{13441}\u{13442}', 'Sam'],
  ['an object placeholder', 'Sam\u{fffc}', 'Sam'],
  ['an unassigned character', 'Sam\u{378}', 'Sam'],
  ['half an emoji', 'Sam' + String.fromCharCode(0xd83d), 'Sam'],
  ['a letter and an accent', 'Zoe\u{308}', 'Zo\u{eb}'],
  ['accents without a letter', '\u{301}\u{302}Sam', 'Sam'],
  ['a pile of accents', 'Sam' + '\u{332}'.repeat(15), 'Sam\u{332}\u{332}\u{332}'],
])('cleans %s', (_, typed, clean) => {
  expect(cleanName(typed)).toBe(clean);
});

test.each([
  "O'Brien",
  // Hindi, with three marks on the first letter.
  '\u{91c}\u{93c}\u{93f}\u{902}\u{926}\u{917}\u{940}',
  'Jean-Luc',
  '\u{674e}\u{5c0f}\u{9f99}',
  '\u{645}\u{631}\u{64a}\u{645}',
  '\u{1f98a}\u{1f98a}',
  '<b>Sam</b>',
  '100%',
])(
  'leaves %s alone',
  (name) => {
    expect(nameSchema.parse(name)).toBe(name);
  },
);

test('cleaning a clean name changes nothing', () => {
  const pieces = [
    'a',
    ' ',
    '\u{301}',
    '\u{327}',
    '\u{308}',
    '\u{200b}',
    '\u{1100}',
    '\u{1161}',
    '\u{2800}',
    'e',
    '\n',
  ];
  // Every combination of up to five pieces.
  let names = [''];
  for (let length = 1; length <= 5; length++) {
    names = names.flatMap((name) => pieces.map((piece) => name + piece));
    const changed = names.filter((name) => cleanName(cleanName(name)) !== cleanName(name));
    expect(changed).toEqual([]);
  }
});

describe('length', () => {
  test.each([
    ['2 characters', 'Jo', true],
    ['20 characters', 'a'.repeat(20), true],
    ['20 emoji', '\u{1f98a}'.repeat(20), true],
    ['20 characters with spaces around them', `  ${'a'.repeat(20)}  `, true],
    ['nothing', '', false],
    ['1 character', 'J', false],
    ['1 emoji', '\u{1f98a}', false],
    ['1 character and spaces', ' J ', false],
    ['1 character and invisible ones', 'J\u{200b}\u{200b}', false],
    ['only invisible characters', '\u{3164}\u{3164}\u{3164}', false],
    ['21 characters', 'a'.repeat(21), false],
  ])('%s: %j is valid: %s', (_, name, valid) => {
    expect(nameSchema.safeParse(name).success).toBe(valid);
  });

  test('very long text is refused without cleaning it, which would be slow', () => {
    const normalize = vi.spyOn(String.prototype, 'normalize');
    // Accents in the wrong order are the slowest to clean.
    const slow = 'a' + '\u{301}\u{327}'.repeat(8_000);
    const valid = nameSchema.safeParse(slow).success;
    const calls = normalize.mock.calls.length;
    normalize.mockRestore();
    expect([valid, calls]).toEqual([false, 0]);
  });
});
