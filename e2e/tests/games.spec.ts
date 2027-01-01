import type { Page } from '@playwright/test';
import { expect, test } from '../players';

const players = (page: Page) => page.getByRole('list', { name: 'Players' }).getByRole('listitem');
const start = (page: Page) => page.getByRole('button', { name: 'Start' });
const watch = (page: Page) => page.getByLabel('Only watch');
const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });

/** The first player makes a room and chooses the game, the others join. */
async function chooseGame([host, ...guests]: Page[]) {
  await host!.goto('./');
  await host!.getByRole('button', { name: 'Create a room' }).click();
  await host!.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Sea Battle');
  for (const [i, guest] of guests.entries()) {
    await guest.goto(host!.url());
    await expect(players(host!)).toHaveCount(i + 2);
  }
}

test('the host chooses the game and settings, and everyone sees them', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await alice.getByRole('button', { name: 'Create a room' }).click();
  await expect(players(alice)).toHaveCount(1);
  await bob.goto(alice.url());
  await expect(bob.getByText('The host is choosing a game.')).toBeVisible();

  await alice.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Sea Battle');
  await expect(bob.getByText('Time for each shot: 1 minute')).toBeVisible();
  await alice.getByRole('combobox', { name: 'Time for each shot' }).selectOption('30 seconds');
  await expect(bob.getByText('Time for each shot: 30 seconds')).toBeVisible();
  await expect(bob.getByText('Waiting for the host to start.')).toBeVisible();
  await expect(start(bob)).toHaveCount(0);

  await alice.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Choose a game');
  await expect(bob.getByText('The host is choosing a game.')).toBeVisible();
});

test('a match only starts with the right number of players', async ({ openPlayers }) => {
  const [alice, bob, carol] = await openPlayers(3);
  await chooseGame([alice]);
  await expect(start(alice)).toBeDisabled();
  await expect(alice.getByText('Send the link to a friend.')).toBeVisible();

  await bob.goto(alice.url());
  await expect(start(alice)).toBeEnabled();
  await carol.goto(alice.url());
  await expect(start(alice)).toBeDisabled();
  await expect(carol.getByText('Someone has to choose to watch.')).toBeVisible();

  await watch(carol).check();
  await expect(players(alice).nth(2)).toContainText('watching');
  await start(alice).click();
  await expect(title(alice, 'Sea Battle')).toBeFocused();
  await expect(bob.getByText('You are watching.')).toHaveCount(0);
  await expect(carol.getByText('turn off “Only watch”')).toBeVisible();

  await watch(carol).uncheck();
  await expect(carol.getByText('You can play in the next match.')).toBeVisible();
  await expect(players(alice).nth(2)).not.toContainText('watching');
});

test('a choice that the server refuses is taken back', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  let refusing = false;
  await alice.routeWebSocket(/socket/, (page) => {
    const server = page.connectToServer();
    page.onMessage((message) => {
      // A request that wants an answer: 42, its number, then its name and data.
      const id = /^42(\d+)\[/.exec(String(message))?.[1];
      if (!refusing || !id) return server.send(message);
      const error = { code: 'rate_limited', message: 'Too many messages' };
      page.send(`43${id}${JSON.stringify([{ ok: false, error }])}`);
    });
  });
  await chooseGame([alice, bob]);

  refusing = true;
  await watch(alice).click();
  await expect(watch(alice)).not.toBeChecked();
  const time = alice.getByRole('combobox', { name: 'Time for each shot' });
  await time.selectOption('30 seconds');
  await expect(alice.getByRole('alert')).toHaveText('That was not changed. Try again.');
  await expect(time.getByRole('option', { selected: true })).toHaveText('1 minute');
  await start(alice).click();
  await expect(alice.getByText('The match did not start. Try again.')).toBeVisible();

  refusing = false;
  await start(alice).click();
  await bob.getByRole('button', { name: 'Leave room' }).click();
  await expect(title(alice, 'You won!')).toBeVisible();
  refusing = true;
  await alice.getByRole('button', { name: 'Change game' }).click();
  await expect(alice.getByRole('alert')).toHaveText('That did not work. Try again.');
});

test('late joiners watch, and the room stays together for the next match', async ({
  openPlayers,
}) => {
  const [alice, bob, carol] = await openPlayers(3);
  await chooseGame([alice, bob]);
  await start(alice).click();
  await expect(title(bob, 'Sea Battle')).toBeVisible();
  await carol.goto(alice.url());
  await expect(carol.getByText('You are watching. You can play in the next match.')).toBeVisible();
  const name = (await players(alice).first().locator('strong').innerText()).trim();

  // A reload keeps the seat.
  await alice.reload();
  await alice.getByRole('button', { name: 'Ready' }).click();
  await expect(alice.getByRole('button', { name: 'Ready' })).toHaveCount(0);

  await bob.getByRole('button', { name: 'Leave room' }).click();
  await expect(title(alice, 'You won!')).toBeVisible();
  await expect(title(carol, `${name} won.`)).toBeVisible();

  await alice.getByRole('button', { name: 'Rematch' }).click();
  await expect(title(carol, 'Sea Battle')).toBeVisible();
  await expect(carol.getByText('You are watching.')).toHaveCount(0);

  await carol.getByRole('button', { name: 'Leave room' }).click();
  await alice.getByRole('button', { name: 'Change game' }).click();
  await expect(title(alice, 'Next game')).toBeFocused();
  await expect(players(alice)).toHaveCount(1);
});

test('when the screen of a game fails, the page shows an error and goes on', async ({
  openPlayers,
  browserName,
}) => {
  const [alice, bob] = await openPlayers(2);
  const broken = 'export default () => { throw new Error("broken screen"); };';
  let scripts = 0;
  await alice.route(/assets\/client-.*\.js/, (route) => {
    scripts++;
    return route.fulfill({ contentType: 'text/javascript', body: broken });
  });
  await chooseGame([alice, bob]);
  // Loaded only when it is played.
  expect(scripts).toBe(0);
  await start(alice).click();
  await expect(alice.getByRole('alert')).toContainText('The game cannot be shown.');
  expect(scripts).toBe(1);
  await expect(players(alice)).toHaveCount(2);
  await expect(bob.getByRole('button', { name: 'Ready' })).toBeVisible();

  // Playwright's WebKit takes the broken one from its cache again.
  if (browserName === 'webkit') {
    test.info().annotations.push({ type: 'not tested', description: 'Reload after the error' });
    return;
  }
  await alice.unroute(/assets\/client-.*\.js/);
  await alice.getByRole('button', { name: 'Reload' }).click();
  await expect(alice.getByRole('button', { name: 'Ready' })).toBeVisible();
});
