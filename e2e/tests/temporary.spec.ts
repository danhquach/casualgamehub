import { expect, test } from '../players';

test('deliberate failure', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await Promise.all([alice.goto('/'), bob.goto('/')]);
  await expect(alice.getByText('not on the page')).toBeVisible({ timeout: 500 });
});
