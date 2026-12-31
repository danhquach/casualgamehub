import { DEFAULT_SERVER_PORT } from '@hub/protocol';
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

test('an error in a page is counted on the server', async ({ openPlayers, request }) => {
  const count = async () => {
    const response = await request.get(`http://localhost:${DEFAULT_SERVER_PORT}/metrics`);
    const { errors } = (await response.json()) as { errors: Record<string, number> };
    return errors['client error'] ?? 0;
  };
  const before = await count();
  const [alice] = await openPlayers(1);
  await alice.goto('./');
  // Like an uncaught error, but a real one would fail this test.
  await alice.evaluate(() => dispatchEvent(new ErrorEvent('error', { error: new Error('test') })));
  await expect.poll(count).toBe(before + 1);
});
