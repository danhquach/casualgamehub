import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { createRoom, expect, test } from '../players';

const button = (within: Page | Locator, name: string | RegExp) =>
  within.getByRole('button', { name, exact: true });
const over = (page: Page) => page.getByRole('heading', { name: /won[.!]$|over|draw/i });

// Each check takes seconds, and every screen is checked several times.
test.describe.configure({ timeout: 180_000 });

/** Off by default in axe, but part of WCAG 2.2 AA. */
const options = { rules: { 'target-size': { enabled: true } } };

/** The automated checks of axe for WCAG 2.2 AA and good practice, in light and dark. */
async function expectAccessible(...pages: Page[]) {
  for (const page of pages) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).options(options).analyze();
      const found = violations.map(({ id, nodes }) => ({
        id,
        nodes: nodes.map(({ html, failureSummary }) => `${html}\n${failureSummary}`),
      }));
      expect.soft(found, `${colorScheme}, ${await page.locator('h2').first().innerText()}`).toEqual([]);
    }
  }
}

/** The first page makes the room and starts, the last one only watches. */
async function start(game: string, pages: Page[]) {
  const [host, ...guests] = pages;
  await host!.goto('./');
  await createRoom(host!, game);
  for (const guest of guests) await guest.goto(host!.url());
  await pages.at(-1)!.getByLabel('Only watch').check();
  const players = host!.getByRole('list', { name: 'Players' }).getByRole('listitem');
  await expect(players).toHaveCount(pages.length);
  await expect(players.filter({ hasText: 'watching' })).toHaveCount(1);
  await button(host!, 'Start').click();
}

/** The page that shows this text, which is one of them. */
async function showing(text: string | RegExp, pages: Page[]): Promise<Page> {
  let found: Page | undefined;
  await expect(async () => {
    for (const page of pages) if (await page.getByText(text).isVisible()) found = page;
    expect(found).toBeDefined();
  }).toPass();
  return found!;
}

test('the hub', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await expect(alice.getByRole('status')).toHaveText('Server: online');
  await expectAccessible(alice);
  await button(alice, 'Change name').click();
  await alice.getByLabel('Room code').fill('no');
  await button(alice, 'Join').click();
  await expect(alice.getByRole('alert')).toBeVisible();
  await expectAccessible(alice);
  await button(alice, 'Cancel').click();

  await createRoom(alice, 'Poker');
  await expect(alice.getByRole('heading', { name: /^Room/ })).toBeVisible();
  await bob.goto('./#/g/poker');
  await expect(bob.getByRole('button', { name: /^Join/ }).first()).toBeVisible();
  await expectAccessible(bob);
  await bob.goto(alice.url());
  await expect(bob.getByText('Poker')).toBeVisible();
  await expectAccessible(alice, bob);
  await bob.goto('./#/r/BCDFGH');
  await expect(bob.getByRole('alert')).toBeVisible();
  await expectAccessible(bob);

  await button(alice, 'Set a password').click();
  await alice.getByLabel('New password').fill('secret');
  await expectAccessible(alice);
  await button(alice, 'Save').click();
  await expect(alice.getByText('New players need the password.')).toBeVisible();
  await bob.goto(alice.url());
  await bob.getByLabel('Password', { exact: true }).fill('wrong');
  await button(bob, 'Join').click();
  await expect(bob.getByRole('alert')).toBeVisible();
  await expectAccessible(alice, bob);
});

test('the pages when something is wrong', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.route(/assets\/client-.*\.js/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export default () => { throw 1; };' }),
  );
  let send: (message: string) => void = () => {};
  await alice.routeWebSocket(/socket\.io/, (client) => {
    const server = client.connectToServer();
    server.onMessage((message) => client.send(message));
    send = (message) => client.send(message);
  });
  await alice.goto('./');
  await createRoom(alice);
  await bob.goto(alice.url());
  await button(alice, 'Start').click();
  await expect(alice.getByRole('alert')).toContainText('The game cannot be shown.');
  send('42["closing",{"msLeft":90000}]');
  await expect(alice.getByText('The server restarts soon')).toBeVisible();
  await expectAccessible(alice);

  // The button that had the focus is gone, so the new page is read from its heading.
  await button(alice, 'Copy link').focus();
  send('42["version",{"version":"newer"}]');
  await expect(alice.getByRole('heading', { name: 'Your room is gone' })).toBeFocused();
  await expectAccessible(alice);

  await button(bob, 'Copy link').focus();
  const tab = await bob.context().newPage();
  await tab.goto(bob.url());
  await expect(bob.getByRole('heading', { name: /in another tab/ })).toBeFocused();
  await expectAccessible(bob);
});

test('what a screen reader gets in a room', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await alice.goto('./');
  await createRoom(alice);
  // The focus moves to the new screen, so it is read.
  await expect(alice.getByRole('heading', { name: /^Room/ })).toBeFocused();
  await bob.goto(alice.url());
  await alice.getByRole('combobox', { name: 'Game', exact: true }).selectOption('Sea Battle');
  // With "you", "host" and "online" as text.
  await expect(alice.getByRole('main')).toMatchAriaSnapshot(`
    - heading "Casual Game Hub" [level=1]
    - button "Sound" [pressed]
    - status: "Server: online"
    - group:
      - paragraph:
        - text: You are
        - strong
        - button "Change name"
      - heading /Room [A-Z0-9]{6}/ [level=2]
      - text: Link to this room
      - textbox "Link to this room"
      - button "Copy link"
      - list "Players":
        - listitem:
          - strong
          - text: you host online
        - listitem:
          - strong
          - text: online
          - button /Remove .+/
      - checkbox "Only watch"
      - text: Only watch
      - button "Leave room"
      - heading "Next game" [level=2]
      - text: Game
      - combobox "Game"
      - text: Mode
      - combobox "Mode"
      - text: Time for each turn
      - combobox "Time for each turn"
      - button "Start"
  `);
  // Changes are read without moving the focus.
  await button(alice, 'Copy link').click();
  await expect(alice.locator('[aria-live], [role=status]').getByText(/^(Link copied|Copy the)/)).toBeVisible();
  await button(alice, 'Start').click();
  await expect(alice.getByRole('heading', { name: 'Sea Battle' })).toBeFocused();
  await bob.getByRole('button', { name: 'Leave room' }).click();
  await expect(over(alice)).toBeFocused();
});

test('Sea Battle', async ({ openPlayers }) => {
  const pages = await openPlayers(3);
  const [alice, bob, carol] = pages;
  await start('Sea Battle', pages);
  await expect(button(alice, 'Ready')).toBeVisible();
  await expectAccessible(alice, carol);
  await button(alice, 'Ready').click();
  await button(bob, 'Ready').click();
  const shooter = await showing('Your turn.', [alice, bob]);
  const water = shooter.getByRole('grid', { name: /'s ships/ }).getByRole('button');
  await water.first().click();
  await expect(shooter.getByRole('button', { name: /^A1, (water|hit|miss)/i })).toBeVisible();
  await expectAccessible(alice, bob, carol);
  await button(bob, 'Leave room').click();
  await expect(over(alice)).toBeVisible();
  await expectAccessible(alice, carol);
});

test('Word Spies', async ({ openPlayers }) => {
  const pages = await openPlayers(5);
  const [a, b, c, d, watcher] = pages;
  await start('Word Spies', pages);
  const team = (page: Page, name: string) =>
    page.getByRole('region', { name: new RegExp(`${name}$`) });
  await button(team(a, 'Sun'), 'Join as spymaster').click();
  await expectAccessible(a, watcher);
  await button(team(b, 'Sun'), 'Join as guesser').click();
  await button(team(c, 'Moon'), 'Join as spymaster').click();
  await button(team(d, 'Moon'), 'Join as guesser').click();
  await expect(b.getByText('Everyone is ready.')).toBeVisible();
  await button(a, 'Start the match').click();
  const spymaster = await showing('Give your team a clue.', [a, c]);
  await expectAccessible(spymaster, b);
  await spymaster.getByLabel('Clue, one word').fill('zzz');
  await button(spymaster, 'Give clue').click();
  const guesser = await showing(/^Your turn. The clue is/, [b, d]);
  const word = guesser.getByRole('list', { name: 'Words' }).getByRole('button').first();
  await word.click();
  await expectAccessible(guesser);
  await button(guesser, /^Reveal/).click();
  await expect(guesser.getByText(/chose “/)).toBeVisible();
  await expectAccessible(...pages);
  await button(a, 'Leave room').click();
  await button(b, 'Leave room').click();
  await expect(over(c)).toBeVisible();
  await expectAccessible(c, watcher);
});

test('Poker', async ({ openPlayers }) => {
  const pages = await openPlayers(4);
  await start('Poker', pages);
  const players = pages.slice(0, 3);
  const first = await showing('Your turn.', players);
  await expectAccessible(first, pages[3]);
  await button(first, 'Fold').click();
  const second = await showing('Your turn.', players.filter((page) => page !== first));
  await button(second, 'Fold').click();
  await expect(first.getByText(/ wins \d+\.$/)).toBeVisible();
  await expectAccessible(first, second);
  await button(first, 'Leave room').click();
  await button(second, 'Leave room').click();
  const [last] = players.filter((page) => page !== first && page !== second);
  await expect(over(last!)).toBeVisible();
  await expectAccessible(last!, pages[3]);
});

test('Match-3 Battle', async ({ openPlayers }) => {
  const pages = await openPlayers(3);
  await start('Match-3 Battle', pages);
  await button(pages[0], 'Ready').click();
  await expect(button(pages[0], 'Wait, not ready')).toBeVisible();
  await expectAccessible(...pages);
  await button(pages[1], 'Ready').click();
  const grid = pages[0].getByRole('grid', { name: 'Your gems' });
  await expect(grid).toHaveAttribute('aria-disabled', 'false');
  await expectAccessible(pages[0], pages[2]);
  await button(pages[0], 'Leave room').click();
  await expect(over(pages[1])).toBeVisible();
  await expectAccessible(pages[1]);
});
