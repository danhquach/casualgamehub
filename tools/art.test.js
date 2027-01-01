import { globSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from 'vitest';

const cwd = join(import.meta.dirname, '..');
const files = globSync('{apps,games}/*/src/**/art/*', { cwd });
const sizeOf = (file) => statSync(join(cwd, file)).size;
const KB = 1024;

/** How much a player loads at most. Pictures are for the hub, the rest is for who opens the game. */
const LIMITS = { picture: 40 * KB, folder: 100 * KB };

test('every game has art', () => {
  const folders = new Set(files.map(dirname));
  for (const game of ['sea-battle', 'word-spies', 'poker', 'match3-battle']) {
    expect(folders).toContain(`games/${game}/src/client/art`);
  }
});

test('art is small', () => {
  const folders = {};
  for (const file of files) {
    if (basename(file) === 'picture.webp') expect(sizeOf(file), file).toBeLessThan(LIMITS.picture);
    else folders[dirname(file)] = (folders[dirname(file)] ?? 0) + sizeOf(file);
  }
  for (const [folder, size] of Object.entries(folders)) {
    expect(size, folder).toBeLessThan(LIMITS.folder);
  }
});

test('docs/ART.md says where every file is from', () => {
  const doc = readFileSync(join(cwd, 'docs/ART.md'), 'utf8');
  for (const file of files) expect(doc).toContain(`\n| \`${file}\` | `);
});
