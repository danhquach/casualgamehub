import { expect, test } from '../players';

test('two players load the home page', async ({ openPlayers }) => {
  const players = await openPlayers(2);

  await Promise.all(
    players.map(async (page) => {
      await page.goto('./');
      await expect(page.getByRole('heading', { name: 'Casual Game Hub' })).toBeVisible();
      await expect(page.getByRole('status')).toHaveText('Server: online');
    }),
  );
});

test('players do not share storage or cookies', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await Promise.all([alice.goto('./'), bob.goto('./')]);

  await alice.evaluate(() => {
    localStorage.setItem('who', 'alice');
    document.cookie = 'who=alice';
  });

  expect(await bob.evaluate(() => [localStorage.getItem('who'), document.cookie])).toEqual([
    null,
    '',
  ]);
});
