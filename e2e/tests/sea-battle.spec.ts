import type { Locator, Page } from '@playwright/test';
import { createRoom, expect, pressTab, test, timeToResult } from '../players';

const PHONE_WIDTH = 320;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const grid = (page: Page, name: string | RegExp) => page.getByRole('grid', { name });
const ships = (water: Locator) => water.getByRole('button', { name: /Flagship|Galleon|Frigate|Cutter|Sloop/ });
const myTurn = (page: Page) => page.getByText('Your turn.');

async function cellNames(cells: Locator): Promise<string[]> {
  const labels = await cells.evaluateAll((all) => all.map((cell) => cell.getAttribute('aria-label')!));
  return labels.map((label) => label.split(',')[0]!);
}

/** The first player makes a room and starts, the others join. From the third on, they watch. */
async function start([host, ...guests]: Page[], mode = 'Classic') {
  await host!.goto('./');
  await createRoom(host!);
  for (const [i, guest] of guests.entries()) {
    await guest.goto(host!.url());
    if (i > 0) await guest.getByLabel('Only watch').check();
  }
  if (mode !== 'Classic') {
    await host!.getByLabel('Mode').selectOption(mode);
    await expect(guests[0]!.getByText(`Mode: ${mode}`)).toBeVisible();
  }
  await button(host!, 'Start').click();
  for (const page of [host!, ...guests]) await expect(page.getByText(`Mode: ${mode}`)).toBeVisible();
}

/** The one of these two who has the first turn, once both are ready. */
async function firstToShoot(one: Page, other: Page): Promise<Page> {
  await expect(one.locator('.turn-sign').getByText(/turn\./)).toBeVisible();
  return (await myTurn(one).isVisible()) ? one : other;
}

async function rename(page: Page, name: string) {
  await button(page, 'Change name').click();
  await page.getByLabel('Your name').fill(name);
  await button(page, 'Save').click();
}

/** The sign and the boards tell a player whose turn it is. */
async function expectAim(page: Page, water: 'enemy' | 'home') {
  await expect(page.locator('.turn-sign.act')).toHaveCount(water === 'enemy' ? 1 : 0);
  await expect(page.locator('.sea-battle-water.here')).toHaveClass(new RegExp(` ${water} `));
  await expect(page.locator('.sea-battle-water.away')).toHaveCount(1);
}

test('a full match, with a reload and a new name on the way', async ({ openPlayers }) => {
  // 34 shots, and CI can be several times slower than a laptop.
  test.setTimeout(120_000);
  const [alice, bob, carol] = await openPlayers(3);
  // One screen that moves is enough, as drawing is slow there.
  for (const page of [bob, carol]) await page.emulateMedia({ reducedMotion: 'reduce' });
  await start([alice, bob, carol]);
  await expect(carol.getByText(/^Waiting for .+ and .+ to place the ships/)).toBeVisible();
  await button(alice, 'Randomise').click();
  await button(alice, 'Ready').click();
  await expect(alice.getByText(/^Waiting for .+ to place the ships/)).toBeVisible();
  await button(bob, 'Ready').click();

  // Alice knows where to shoot, because the test looks at Bob's screen. Bob only hits water.
  const targets = await cellNames(ships(grid(bob, 'Your ships')));
  expect(targets).toHaveLength(17);
  const hidden = new Set(await cellNames(ships(grid(alice, 'Your ships'))));
  const all = await cellNames(grid(alice, 'Your ships').getByRole('button'));
  const water = all.filter((cell) => !hidden.has(cell));
  for (const page of [alice, carol]) {
    await expect(grid(page, /ships/)).toHaveCount(2);
    const seen = await cellNames(ships(grid(page, /'s ships/)));
    expect(seen).toEqual([]);
  }

  const shoot = async (page: Page, cell: string) => {
    await grid(page, /'s ships/).getByRole('button', { name: cell, exact: true }).click();
    await expect(page.getByText(`You shot at ${cell} and`)).toBeVisible();
  };
  if ((await firstToShoot(alice, bob)) === bob) await shoot(bob, water.pop()!);

  const toResult = await timeToResult(alice);
  for (const [i, target] of targets.entries()) {
    await expect(myTurn(alice)).toBeVisible();
    await expectAim(alice, 'enemy');
    await expectAim(bob, 'home');
    await shoot(alice, target);
    await expect(alice.locator('.enemy .sea-battle-effect')).toHaveClass(/ (hit|sunk)$/);
    if (i === targets.length - 1) break;
    await expect(myTurn(bob)).toBeVisible();
    await expectAim(bob, 'enemy');

    if (i === 4) {
      await bob.reload();
      await expect(myTurn(bob)).toBeVisible();
      await expect(ships(grid(bob, 'Your ships'))).toHaveCount(17);
      await expect(grid(bob, 'Your ships').getByRole('button', { name: /hit|sunk/ })).toHaveCount(5);
      // The last shot is marked, but does not land again.
      await expect(bob.locator('.home .last')).toHaveCount(1);
      await expect(bob.locator('.sea-battle-effect')).toHaveCount(0);
    }
    if (i === 6) {
      await rename(bob, '<b>Bob</b>');
      await expect(grid(alice, "<b>Bob</b>'s ships")).toBeVisible();
      await expect(alice.getByText("<b>Bob</b>'s turn.")).toBeVisible();
      await expect(grid(carol, "<b>Bob</b>'s ships")).toBeVisible();
    }
    await shoot(bob, water.pop()!);
    await expect(alice.locator('.home .sea-battle-effect')).toHaveClass(/ miss$/);
  }

  await expect(alice.getByRole('heading', { name: 'You won!' })).toBeVisible();
  // The last ship is seen sinking before the result covers it.
  expect(await toResult()).toBeGreaterThan(900);
  await expect(alice.getByText("<b>Bob</b>'s ships are all sunk.")).toBeVisible();
  await expect(carol.getByRole('listitem').filter({ hasText: /^\w+ sunk$/ })).toHaveCount(5);
  // Now everyone sees where Alice's ships were.
  await expect(ships(grid(bob, /'s ships/))).toHaveCount(17);
});

test('in Salvo, a turn has a shot for each ship, and everyone sees how many are left', async ({
  openPlayers,
}) => {
  const pages = await openPlayers(3);
  const [alice, bob, carol] = pages;
  await start(pages, 'Salvo');
  for (const page of [alice, bob]) await button(page, 'Ready').click();
  const first = await firstToShoot(alice, bob);
  const second = first === alice ? bob : alice;
  await expect(first.getByText('Your turn. Choose a cell to shoot at. 5 shots left.')).toBeVisible();
  await first.getByText('How to play').click();
  const help = first.locator('.sea-battle details').getByRole('listitem');
  await expect(help).toHaveText([
    /^Salvo \(this match\): In each turn, you have one shot for every ship/,
    /^Classic: One shot each turn/,
    /^Streak: After every hit you shoot again/,
  ]);

  const sloop = await cellNames(grid(second, 'Your ships').getByRole('button', { name: /Sloop/ }));
  const water = await cellNames(grid(second, 'Your ships').getByRole('button', { name: /^[A-J]\d+$/ }));
  const cells = [...sloop, ...water.slice(0, 3)];
  for (const [i, cell] of cells.entries()) {
    await grid(first, /'s ships/).getByRole('button', { name: cell, exact: true }).click();
    await expect(first.getByText(`You shot at ${cell} and`)).toBeVisible();
    const left = 4 - i;
    if (left === 0) break;
    for (const page of pages) {
      await expect(page.getByText(`${left} ${left === 1 ? 'shot' : 'shots'} left.`)).toBeVisible();
    }
    if (left === 2) {
      await first.reload();
      await expect(first.getByText('2 shots left.')).toBeVisible();
    }
  }
  // One ship less, one shot less.
  await expect(second.getByText('Your turn. Choose a cell to shoot at. 4 shots left.')).toBeVisible();
  await expect(carol.getByText(/'s turn\. 4 shots left\.$/)).toBeVisible();
});

test('in Streak, a hit gives another shot until a miss', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  await start(pages, 'Streak');
  for (const page of pages) await button(page, 'Ready').click();
  const first = await firstToShoot(pages[0], pages[1]);
  const second = pages.find((page) => page !== first)!;
  const sloop = await cellNames(grid(second, 'Your ships').getByRole('button', { name: /Sloop/ }));
  const [water] = await cellNames(
    grid(second, 'Your ships').getByRole('button', { name: /^[A-J]\d+$/ }),
  );
  const shoot = (page: Page, cell: string) =>
    grid(page, /'s ships/).getByRole('button', { name: cell, exact: true }).click();
  for (const [i, cell] of sloop.entries()) {
    await shoot(first, cell);
    await expect(first.getByText(`You shot at ${cell} and ${i ? 'sank the Sloop' : 'hit'}.`)).toBeVisible();
    await expect(first.getByText('Your turn. You hit, so shoot again.')).toBeVisible();
    await expect(second.getByText(/ hit and shoots again\.$/)).toBeVisible();
    await expectAim(first, 'enemy');
    await expectAim(second, 'home');
  }
  await shoot(first, water!);
  await expect(second.getByText('Your turn. Choose a cell to shoot at.')).toBeVisible();
  await expectAim(first, 'home');
});

test('ships are placed and shots fired with only a keyboard', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  await start([alice, bob]);
  const { keyboard } = alice;
  await button(alice, 'Sloop (2)').focus();
  await keyboard.press('Enter');
  await expect(button(alice, 'Sloop (2)')).toHaveAttribute('aria-pressed', 'true');

  await pressTab(alice);
  const first = grid(alice, 'Your ships').getByRole('button').first();
  await expect(first).toBeFocused();
  await keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  await keyboard.press('ArrowDown');
  await keyboard.press('ArrowRight');
  await expect(grid(alice, 'Your ships').getByRole('button').nth(11)).toBeFocused();
  await pressTab(alice);
  await expect(button(alice, 'Turn Sloop')).toBeFocused();
  const before = await cellNames(ships(grid(alice, 'Your ships')));
  await keyboard.press('Enter');
  await expect.poll(() => cellNames(ships(grid(alice, 'Your ships')))).not.toEqual(before);
  await pressTab(alice);
  await pressTab(alice);
  await expect(button(alice, 'Ready')).toBeFocused();
  await keyboard.press('Enter');
  await expect(alice.getByText(/^Waiting for/)).toBeVisible();
  await expect(alice.locator(':focus')).toContainText('Waiting for');

  await button(bob, 'Ready').click();
  if ((await firstToShoot(alice, bob)) === bob) {
    await grid(bob, /'s ships/).getByRole('button').first().click();
  }
  await expect(myTurn(alice)).toBeVisible();
  // First to one's own ships, then to those to shoot at.
  await pressTab(alice);
  await pressTab(alice);
  await keyboard.press('ArrowRight');
  await keyboard.press('Space');
  await expect(alice.getByText('You shot at B1 and')).toBeVisible();
  // The focus stays, also while the other player has their turn.
  await expect(grid(alice, /'s ships/).getByRole('button').nth(1)).toBeFocused();
});

test('a move that is refused says why, and can be made again', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
  /** "late": the refusal comes after the view of the next turn, as when the time runs out. */
  let refusing: boolean | 'late' = true;
  await alice.routeWebSocket(/socket/, (page) => {
    const server = page.connectToServer();
    let late: string | undefined;
    const refuse = (id: string) => {
      const error = { code: 'refused', message: 'The <b>sea</b> is closed.' };
      page.send(`43${id}${JSON.stringify([{ ok: false, error }])}`);
    };
    page.onMessage((message) => {
      const id = /^42(\d+)\["action"/.exec(String(message))?.[1];
      if (id && refusing === true) return refuse(id);
      if (id && refusing === 'late') late = id;
      server.send(message);
    });
    server.onMessage((message) => {
      if (late && String(message).startsWith(`43${late}[`)) return refuse(late);
      page.send(message);
    });
  });
  await start([alice, bob]);
  await button(alice, 'Ready').click();
  await expect(alice.getByRole('alert')).toHaveText('The <b>sea</b> is closed.');
  refusing = false;
  await button(alice, 'Ready').click();
  await expect(alice.getByText(/^Waiting for/)).toBeVisible();
  await expect(alice.getByRole('alert')).toHaveCount(0);
  await expect(ships(grid(alice, 'Your ships'))).toHaveCount(17);

  // The reason goes away with the turn it was about.
  await button(bob, 'Ready').click();
  const target = grid(alice, /'s ships/).getByRole('button', { name: 'A1', exact: true });
  if ((await firstToShoot(alice, bob)) === bob) {
    await grid(bob, /'s ships/).getByRole('button').first().click();
  }
  await expect(myTurn(alice)).toBeVisible();
  refusing = true;
  await target.click();
  await expect(alice.getByRole('alert')).toBeVisible();
  refusing = false;
  await target.click();
  await expect(alice.getByText('You shot at A1')).toBeVisible();
  await expect(alice.getByRole('alert')).toHaveCount(0);

  const shoot = (page: Page, cell: string) =>
    grid(page, /'s ships/).getByRole('button', { name: cell, exact: true }).click();
  await shoot(bob, 'B2');
  await expect(myTurn(alice)).toBeVisible();
  refusing = 'late';
  await shoot(alice, 'B1');
  await expect(myTurn(bob)).toBeVisible();
  await expect(alice.getByRole('alert')).toBeVisible();
  await shoot(bob, 'C2');
  await expect(myTurn(alice)).toBeVisible();
  await expect(alice.getByRole('alert')).toHaveCount(0);
});

test('on a small phone, ships are moved and shots fired by touch, and everything fits', async ({
  openPlayers,
}) => {
  const viewport = { width: PHONE_WIDTH, height: 568 };
  const [alice, bob] = await openPlayers(2, { viewport, hasTouch: true, isMobile: true });
  await start([alice, bob]);
  const mine = grid(alice, 'Your ships');
  await button(alice, 'Sloop (2)').tap();
  // A cell where the ship has room, whichever way it lies.
  const labels = mine.getByRole('button').evaluateAll((all) => all.map((cell) => cell.ariaLabel!));
  const isWater = (label?: string) => /^[A-J]\d+$/.test(label ?? '');
  const target = (await labels).findIndex((label, i, all) =>
    [label, i % 10 < 9 ? all[i + 1] : '', all[i + 10]].every(isWater),
  );
  await mine.getByRole('button').nth(target).tap();
  await expect(mine.getByRole('button').nth(target)).toHaveAccessibleName(/, Sloop, chosen$/);
  await button(alice, 'Turn Sloop').tap();
  await expect(mine.getByRole('button', { name: 'Sloop, chosen' })).toHaveCount(2);
  // The picture of a ship covers its cells, but does not take their taps.
  const galleon = mine.getByRole('button', { name: /, Galleon$/ });
  await expect(galleon).toHaveCount(4);
  for (const cell of await galleon.all()) {
    await cell.scrollIntoViewIfNeeded();
    const label = await cell.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2)?.ariaLabel;
    });
    expect(label).toBe(await cell.getAttribute('aria-label'));
  }
  await expectToFit(alice);

  await button(alice, 'Ready').tap();
  await button(bob, 'Ready').tap();
  const first = await firstToShoot(alice, bob);
  await grid(first, /'s ships/).getByRole('button', { name: 'C3', exact: true }).tap();
  await expect(first.getByText('You shot at C3')).toBeVisible();
  await expectToFit(alice);
});

for (const [width, height] of [
  [390, 664],
  [PHONE_WIDTH, 568],
  [PHONE_WIDTH, 454],
  [667, 375],
] as const) {
  test(`own ships stay in sight on a screen of ${width} by ${height}`, async ({ openPlayers }) => {
    const pages = await openPlayers(2, { viewport: { width, height }, hasTouch: true });
    const sends = new Map<Page, (message: string) => void>();
    for (const page of pages) {
      await page.routeWebSocket(/socket\.io/, (client) => {
        const server = client.connectToServer();
        server.onMessage((message) => client.send(message));
        sends.set(page, (message) => client.send(message));
      });
    }
    await start(pages);
    for (const page of pages) await button(page, 'Ready').tap();
    const first = await firstToShoot(pages[0], pages[1]);
    const target = grid(first, /'s ships/);
    const last = target.getByRole('button', { name: 'J10', exact: true });
    await last.evaluate((cell) => cell.scrollIntoView({ block: 'end' }));
    await expect(last).toBeInViewport({ ratio: 0.98 });
    await expect(grid(first, 'Your ships')).toBeInViewport({ ratio: 0.98 });
    await last.tap();
    await expect(first.getByText('You shot at J10')).toBeVisible();
    // The splash at the edge does not make the page wider.
    const wide = await first.locator('html').evaluate((html) => html.scrollWidth);
    expect(wide).toBeLessThanOrEqual(width);

    // Also not behind the warning that the server restarts.
    sends.get(first)!('42["closing",{"msLeft":90000}]');
    const warning = first.locator('.closing');
    await expect(warning).toBeVisible();
    await target.getByRole('button').last().evaluate((cell) => cell.scrollIntoView({ block: 'end' }));
    await expect(grid(first, 'Your ships')).toBeInViewport({ ratio: 0.98 });
    const covered = (await warning.boundingBox())!;
    const own = (await grid(first, 'Your ships').boundingBox())!;
    expect(own.y).toBeGreaterThanOrEqual(covered.y + covered.height);
  });
}

test('with reduced motion, shots land without movement', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  for (const page of pages) await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(pages);
  for (const page of pages) await button(page, 'Ready').click();
  const first = await firstToShoot(pages[0], pages[1]);
  const second = pages.find((page) => page !== first)!;
  // A hit, as a miss does not shake the board anyway.
  const [target] = await cellNames(ships(grid(second, 'Your ships')));
  await grid(first, /'s ships/).getByRole('button', { name: target!, exact: true }).click();
  for (const page of pages) {
    await expect(page.locator('.sea-battle-effect.hit')).toBeAttached();
    const moving = await page.locator('.sea-battle').evaluate(
      (game) => game.getAnimations({ subtree: true }).length,
    );
    expect(moving).toBe(0);
  }
});

/** Nothing sticks out at the side, and cells are big enough to tap. */
async function expectToFit(page: Page) {
  expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(PHONE_WIDTH);
  // The last water is the one to tap.
  const cell = (await page.getByRole('gridcell').getByRole('button').last().boundingBox())!;
  expect(cell.width).toBeGreaterThanOrEqual(24);
  expect(cell.height).toBeGreaterThanOrEqual(24);
}
