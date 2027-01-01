import type { Page } from '@playwright/test';
import { createRoom, expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('one person adds a bot and plays against it', async ({ openPlayers }) => {
  const [alice] = await openPlayers(1);
  await alice.goto('./');
  await createRoom(alice, 'Sea Battle');
  await expect(button(alice, 'Start')).toBeDisabled();
  // With the keyboard, as a click does not focus a button in Safari.
  await button(alice, 'Add a bot').press('Enter');
  await expect(players(alice).nth(1)).toContainText(/Bot \w+.*bot/);
  await expect(button(alice, 'No place for another bot')).toBeFocused();

  // Without a question, as a bot does not mind.
  await players(alice).nth(1).getByRole('button', { name: /^Remove Bot/ }).click();
  await expect(players(alice)).toHaveCount(1);
  await button(alice, 'Add a bot').click();
  await button(alice, 'Start').click();
  await button(alice, 'Ready').click();
  // The bot places its ships and shoots by itself.
  const mine = alice.getByRole('grid', { name: 'Your ships' });
  const shot = mine.getByRole('button', { name: /, (hit|miss|sunk)/ }).first();
  const target = alice.getByRole('grid', { name: /^Bot \w+'s ships$/ });
  await expect(async () => {
    if (await alice.getByText('Your turn.').isVisible()) {
      await target.getByRole('button', { name: /^[A-J]\d+$/ }).first().click();
    }
    await expect(shot).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 25_000 });
  await expect(players(alice).getByRole('button', { name: /^Remove/ })).toHaveCount(0);
});

test('bots fill the teams of Word Spies, which the room says something about', async ({
  openPlayers,
}) => {
  const [alice] = await openPlayers(1);
  await alice.goto('./');
  await createRoom(alice, 'Word Spies');
  for (let i = 0; i < 3; i++) {
    await button(alice, 'Add a bot').click();
    await expect(players(alice)).toHaveCount(i + 2);
  }
  await expect(alice.getByText('Bots are weak at this game.')).toBeVisible();
  await button(alice, 'Start').click();
  await button(alice, 'Join as spymaster').first().click();
  await expect(button(alice, 'Start the match')).toHaveAttribute('aria-disabled', 'false', {
    timeout: 20_000,
  });
  await button(alice, 'Start the match').click();
  await expect(alice.getByText('You are the spymaster of Sun.')).toBeVisible();
});
