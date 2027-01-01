import type { Page } from '@playwright/test';
import { expect, test } from '../players';

/** The name before the hash, which can have a hyphen itself. */
const ART = /assets\/([a-z]+)-[\w-]{8}\.webp$/;
const PICTURES = ['logo', 'picture', 'picture', 'picture', 'picture'];

/** The names of all pictures the page has loaded, without the hash and the browser icon. */
function recordArt(page: Page): () => string[] {
  const loaded = new Map<string, number>();
  page.on('response', (response) => {
    const name = ART.exec(response.url())?.[1];
    if (name) loaded.set(response.url(), response.status());
  });
  return () => {
    expect([...loaded.values()].filter((status) => status !== 200 && status !== 304)).toEqual([]);
    return [...loaded.keys()].map((url) => ART.exec(url)![1]!).sort();
  };
}

test('the art of a game loads only when it is opened', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  const art = recordArt(alice);
  await alice.goto('./');
  await expect(alice.getByRole('status')).toHaveText('Server: online');
  await expect.poll(art).toEqual(PICTURES);
  for (const picture of await alice.locator('img').all()) {
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }

  await alice.getByRole('button', { name: 'Create a room' }).click();
  await alice.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Sea Battle');
  await bob.goto(alice.url());
  await alice.getByRole('button', { name: 'Start' }).click();
  await expect(alice.getByRole('grid', { name: 'Your ships' })).toBeVisible();
  const ships = ['cutter', 'flagship', 'frigate', 'galleon', 'sloop', 'water'];
  await expect.poll(art).toEqual([...PICTURES, ...ships].sort());

  // Before the first shot, so a deploy during the match cannot take them away.
  for (const page of [alice, bob]) await page.getByRole('button', { name: 'Ready' }).click();
  await expect(alice.getByText(/turn\./)).toBeVisible();
  await expect.poll(art).toEqual([...PICTURES, ...ships, 'hit', 'miss', 'sunk'].sort());
});
