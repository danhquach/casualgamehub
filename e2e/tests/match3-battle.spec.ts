import type { Locator, Page } from '@playwright/test';
import { controlNetwork } from '../network';
import { createRoom, expect, test } from '../players';

const SIZE = 8;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const grid = (page: Page) => page.getByRole('grid', { name: 'Your gems' });
const cells = (page: Page) => grid(page).getByRole('gridcell');

/** The first player makes a room, the second one joins, the others watch. Nobody is ready yet. */
async function open(pages: Page[]) {
  const [host, ...guests] = pages;
  await host!.goto('./');
  await createRoom(host!, 'Match-3 Battle');
  for (const [i, guest] of guests.entries()) {
    await guest.goto(host!.url());
    if (i > 0) await guest.getByLabel('Only watch').check();
  }
  const players = host!.getByRole('list', { name: 'Players' }).getByRole('listitem');
  await expect(players).toHaveCount(pages.length);
  await expect(players.filter({ hasText: 'watching' })).toHaveCount(pages.length - 2);
  await button(host!, 'Start').click();
  await expect(host!.getByText('The match starts when both players are ready.', { exact: true })).toBeVisible();
}

/** The same, and both players are ready and can swap. */
async function start(pages: Page[]) {
  await open(pages);
  for (const page of pages.slice(0, 2)) await button(page, 'Ready').click();
  for (const page of pages.slice(0, 2)) {
    await expect(cells(page)).toHaveCount(SIZE * SIZE);
    await expect(grid(page)).toHaveAttribute('aria-disabled', 'false');
    await expect(grid(page)).toHaveAttribute('aria-busy', 'false');
  }
}

/** Such as "fire" or "fire, frozen", for every cell. */
async function gemsOf(page: Page): Promise<string[]> {
  const labels = await cells(page).evaluateAll((all) =>
    all.map((cell) => cell.getAttribute('aria-label')!),
  );
  return labels.map((label) => label.replace(/, row .*/, ''));
}

interface Swap {
  from: number;
  to: number;
  /** How many gems it clears at first. */
  gems: number;
  attack: boolean;
}

/** All swaps of cells next to each other without ice, also those that make no line. */
function swapsOf(gems: string[]): Swap[] {
  const kinds = gems.map((gem) => gem.replace(', frozen', ''));
  const lineAt = (board: string[], cell: number) => {
    const count = (step: number) => {
      let found = 0;
      for (let next = cell + step; board[next] === board[cell]; next += step) {
        if (Math.abs(step) === 1 && Math.floor(next / SIZE) !== Math.floor(cell / SIZE)) break;
        found++;
      }
      return found;
    };
    const lines = [count(-1) + count(1), count(-SIZE) + count(SIZE)].filter((line) => line >= 2);
    return lines.length === 0 ? 0 : 1 + lines.reduce((sum, line) => sum + line, 0);
  };
  return gems.flatMap((_, from) =>
    [from + 1, from + SIZE].flatMap((to) => {
      if (to >= SIZE * SIZE || (to === from + 1 && to % SIZE === 0)) return [];
      if (gems[from]!.includes('frozen') || gems[to]!.includes('frozen')) return [];
      const board = kinds.with(from, kinds[to]!).with(to, kinds[from]!);
      const lines = [lineAt(board, from), lineAt(board, to)];
      const attack = [from, to].some(
        (cell, i) => lines[i]! > 0 && !['earth', 'wood'].includes(board[cell]!),
      );
      return [{ from, to, gems: lines[0]! + lines[1]!, attack }];
    }),
  );
}

/** The swap that hurts the opponent most. */
async function bestSwap(page: Page): Promise<Swap> {
  const swaps = swapsOf(await gemsOf(page)).filter(({ gems }) => gems > 0);
  const value = ({ gems, attack }: Swap) => gems + (attack ? 10 : 0);
  return swaps.sort((a, b) => value(b) - value(a))[0]!;
}

const isOver = (page: Page) => page.getByRole('heading', { name: /won[.!]$/ }).isVisible();

/** Chooses one gem and then the other. */
async function swap(page: Page, { from, to }: Swap) {
  await cells(page).nth(from).click();
  await cells(page).nth(to).click();
}

/** Until the match is over. Gives the number of swaps. */
async function playToTheEnd(page: Page): Promise<number> {
  for (let count = 0; ; count++) {
    // Also when the match is over: the last move is shown to its end.
    await expect(grid(page)).toHaveAttribute('aria-busy', 'false', { timeout: 10_000 });
    if (await isOver(page)) return count;
    // No swap was refused.
    await expect(page.getByRole('alert')).toHaveText('');
    await swap(page, await bestSwap(page));
  }
}

/** Notes which effects show from now on, also those that are gone right away. */
async function recordEffects(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (...args) {
      if (this.matches('.match3-battle-gems')) seen.push('shake');
      return animate.apply(this, args);
    };
    const parts = {
      flight: '.match3-battle-sky i',
      burst: '.match3-battle-impact i',
      flash: '.match3-battle-flash',
      change: '.match3-battle-upright > b',
    };
    new MutationObserver(() => {
      for (const [name, part] of Object.entries(parts)) {
        if (document.querySelector(part)) seen.push(name);
      }
      if (document.querySelector('.ending') && !seen.some((name) => name.startsWith('end'))) {
        const health = [...document.querySelectorAll('.match3-battle-upright.health strong')];
        seen.push(`end with ${Math.min(...health.map((number) => Number(number.textContent)))}`);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}
const effectsOf = (page: Page) =>
  page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)].sort());
const movementOf = async (page: Page) =>
  (await effectsOf(page)).filter((name) => /flight|burst|shake/.test(name));

test('a full match to a win with 150 ms to the server and back', async ({ openPlayers }) => {
  test.setTimeout(120_000);
  const pages = await openPlayers(3);
  const [winner, loser, watcher] = pages;
  await controlNetwork(winner, 75);
  await watcher.emulateMedia({ reducedMotion: 'reduce' });
  await start(pages);
  await expect(watcher.getByRole('img', { name: /^Gems/ })).toHaveCount(2);

  // The first change on the screen is the swap, before the server has answered.
  const first = await bestSwap(winner);
  const before = await gemsOf(winner);
  await cells(winner).nth(first.from).click();
  const early = await cells(winner).nth(first.to).evaluate((cell) => {
    // Not the next frame: a slow browser may draw it after the move.
    const change = new Promise<{ gem: string | null; noSwapYet: number }>((resolve) => {
      new MutationObserver(() => {
        const texts = [...document.querySelectorAll('p')].map((p) => p.textContent);
        const noSwapYet = texts.filter((text) => text === 'No swap yet.').length;
        resolve({ gem: cell.getAttribute('aria-label'), noSwapYet });
      }).observe(cell, { attributeFilter: ['aria-label'] });
    });
    (cell as HTMLElement).click();
    return change;
  });
  expect(early.gem).toContain(before[first.from]!);
  expect(early.noSwapYet).toBe(2);
  await expect(winner.getByText('No swap yet.')).toHaveCount(1);
  await expect(grid(winner)).toHaveAttribute('aria-busy', 'false');

  // The end of the move is exactly what the server has.
  const after = await gemsOf(winner);
  expect(after).not.toEqual(before);
  await winner.reload();
  await expect(cells(winner)).toHaveCount(SIZE * SIZE);
  expect(await gemsOf(winner)).toEqual(after);

  // Both can play at the same time.
  await swap(loser, await bestSwap(loser));
  await expect(loser.getByText('No swap yet.')).toHaveCount(0);

  // What it did has to be there before the next swap is chosen.
  await expect(winner.getByText('No swap yet.')).toHaveCount(0);

  // A hit shakes what is drawn, but never the place of a tap.
  await loser.evaluate(() => {
    const places = { gems: new Set<number>(), cells: new Set<number>() };
    Object.assign(window, { places });
    const look = () => {
      for (const part of ['gems', 'cells'] as const) {
        const element = document.querySelector(`.match3-battle-mine .match3-battle-${part}`)!;
        places[part].add(element.getBoundingClientRect().x);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await recordEffects(loser);
  await recordEffects(watcher);
  await playToTheEnd(winner);
  const places = await loser.evaluate(() => {
    const { gems, cells } = (window as unknown as { places: Record<string, Set<number>> }).places;
    return { gems: gems!.size, cells: cells!.size };
  });
  expect(places.gems).toBeGreaterThan(1);
  expect(places.cells).toBe(1);
  // The result waits for the hit that decides the match.
  await expect
    .poll(() => effectsOf(loser))
    .toEqual(['burst', 'change', 'end with 0', 'flash', 'flight', 'shake']);
  expect(await effectsOf(watcher)).toContain('flash');
  expect(await movementOf(watcher)).toEqual([]);
  await expect(winner.getByRole('heading', { name: 'You won!' })).toBeVisible();
  for (const page of pages) await expect(page.getByText('had no health left.')).toBeVisible();
  // The skill that ended it is shown on the board it hit, but not again after a reload.
  const effects = winner.locator('.match3-battle-effects p');
  await expect(effects.first()).toBeAttached();
  await winner.reload();
  await expect(winner.getByText('had no health left.')).toBeVisible();
  await expect(effects).toHaveCount(0);
  await expect(loser.getByRole('heading', { name: /won\.$/ })).toBeVisible();
});

test('the match starts when both are ready, and not before', async ({ openPlayers }) => {
  const pages = await openPlayers(3);
  const [alice, bob, carol] = pages;
  await open(pages);
  const late = (page: Page) => page.getByText('Not ready yet');
  const takeBack = 'Wait, not ready';
  for (const page of pages) await expect(late(page)).toHaveCount(2);
  await expect(carol.getByText(/^Waiting for .+ and .+ to be ready\.$/)).toBeVisible();
  await expect(button(carol, 'Ready')).toHaveCount(0);

  await button(alice, 'Ready').press('Enter');
  for (const page of pages) await expect(late(page)).toHaveCount(1);
  // The button stays where it is, and has the focus.
  await expect(button(alice, takeBack)).toBeFocused();
  await expect(bob.getByText(/ is ready\. Press Ready to start\.$/)).toBeVisible();
  await button(alice, takeBack).press('Enter');
  for (const page of pages) await expect(late(page)).toHaveCount(2);
  // The second click does not take it back.
  await button(bob, 'Ready').dblclick();
  await expect(button(bob, takeBack)).toBeVisible();

  // Longer than the countdown. Nothing starts, and a reload changes nothing.
  await alice.waitForTimeout(3500);
  await bob.reload();
  await expect(button(bob, takeBack)).toBeVisible();
  for (const page of pages) {
    await expect(late(page)).toHaveCount(1);
    await expect(page.getByRole('timer')).toHaveCount(0);
    await expect(page.locator('.match3-battle-gems')).toHaveCount(0);
  }

  await button(alice, 'Ready').press('Enter');
  for (const page of pages) {
    await expect(page.getByText(/^Starts in: 0:0[1-3]$/)).toBeVisible();
    await expect(page.locator('.match3-battle-gems')).toHaveCount(2);
  }
  // The button is gone, so a screen reader goes on with what happens now.
  await expect(alice.locator(':focus')).toContainText('Get ready.');
  await expect(grid(alice)).toHaveAttribute('aria-disabled', 'true');
  await expect(grid(alice)).toHaveAttribute('aria-disabled', 'false');
  await expect(alice.getByText(/^Time left: (3:00|2:5\d)$/)).toBeVisible();

  // A rematch asks both again. Who leaves while waiting loses.
  const { hash } = new URL(alice.url());
  await button(bob, 'Leave room').click();
  await expect(alice.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await bob.goto(`./${hash}`);
  await carol.getByLabel('Only watch').check();
  await expect(alice.getByRole('listitem').filter({ hasText: 'watching' })).toHaveCount(1);
  await button(alice, 'Rematch').click();
  for (const page of pages) await expect(late(page)).toHaveCount(2);
  await button(alice, 'Ready').click();
  await button(bob, 'Leave room').click();
  await expect(alice.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(alice.getByText(/ left\.$/)).toBeVisible();
});

test('each player chooses the side and the size of their own board', async ({ openPlayers }) => {
  const pages = await openPlayers(2, { viewport: { width: 1280, height: 800 } });
  await open(pages);
  const [player, opponent] = pages;
  const choice = (page: Page, name: string) => page.getByRole('checkbox', { name });
  const right = choice(player, 'My board on the right');
  const large = choice(player, 'My board larger');
  const boards = async (page: Page) => {
    const boxes = ['mine', 'other'].map((whose) =>
      page.locator(`.match3-battle-${whose} .match3-battle-board`).boundingBox(),
    );
    const [mine, other] = await Promise.all(boxes);
    return { mine: mine!, other: other! };
  };
  const expectLayout = async (page: Page, side: 'left' | 'right', size: 'equal' | 'large') => {
    const { mine, other } = await boards(page);
    expect(mine.x < other.x ? 'left' : 'right').toBe(side);
    if (size === 'equal') expect(mine.width).toBeCloseTo(other.width, 0);
    else expect(mine.width).toBeGreaterThan(1.3 * other.width);
    // Both are squares.
    for (const { width, height } of [mine, other]) expect(width).toBeCloseTo(height, 0);
  };
  await expectLayout(player, 'left', 'equal');
  const equal = (await boards(player)).mine.width;

  // While waiting, with only the keyboard. The focus stays when the match starts.
  await button(player, 'Ready').click();
  await right.focus();
  await player.keyboard.press('Space');
  await expect(right).toBeChecked();
  await expectLayout(player, 'right', 'equal');
  await button(opponent, 'Ready').click();
  await expect(grid(player)).toHaveAttribute('aria-disabled', 'false');
  await expect(right).toBeFocused();
  await expectLayout(player, 'right', 'equal');

  // During the match, also with a gem that is already chosen.
  const { from, to } = await bestSwap(player);
  await cells(player).nth(from).click();
  for (const [side, size] of [
    ['right', 'large'],
    ['left', 'large'],
    ['left', 'equal'],
    ['right', 'large'],
  ] as const) {
    await right.setChecked(side === 'right');
    await large.setChecked(size === 'large');
    await expectLayout(player, side, size);
    if (size === 'large') expect((await boards(player)).mine.width).toBeGreaterThan(equal);
    const parts = player.locator(
      '.match3-battle-board, .match3-battle-bars, .match3-battle-charge, .match3-battle-layout, [role=timer]',
    );
    await expect(parts).toHaveCount(8);
    for (const part of await parts.all()) await expect(part).toBeInViewport({ ratio: 1 });
    const wide = await player.locator('html').evaluate((html) => html.scrollWidth);
    expect(wide).toBeLessThanOrEqual(1280);
  }
  await expect(cells(player).nth(from)).toHaveAttribute('aria-selected', 'true');
  await cells(player).nth(to).click();
  await expect(player.getByText('No swap yet.')).toHaveCount(1);

  // Also larger on a phone on its side, where there is less room.
  await player.setViewportSize({ width: 844, height: 390 });
  await expectLayout(player, 'right', 'large');
  const low = (await boards(player)).mine.width;
  await large.uncheck();
  expect(low).toBeGreaterThan((await boards(player)).mine.width);
  await large.check();
  await player.setViewportSize({ width: 1280, height: 800 });

  // It is only for this player, and remembered.
  await expectLayout(opponent, 'left', 'equal');
  await player.reload();
  await expect(right).toBeChecked();
  await expect(large).toBeChecked();
  await expectLayout(player, 'right', 'large');
  await player.evaluate(() => localStorage.setItem('match3-battle.layout', '{"right":"<b>"}'));
  await player.reload();
  await expect(right).not.toBeChecked();
  await expect(large).not.toBeChecked();
  await expectLayout(player, 'left', 'equal');
});

test('a swap that is not possible goes back', async ({ openPlayers }) => {
  const [player, other] = await openPlayers(2);
  const network = await controlNetwork(player, 1000);
  await start([player, other]);
  const before = await gemsOf(player);
  const useless = swapsOf(before).find(
    ({ gems, from, to }) => gems === 0 && before[from] !== before[to],
  );
  await swap(player, useless!);
  await expect(player.getByRole('alert')).toHaveText('That swap makes no line of three.');
  await expect(grid(player)).toHaveAttribute('aria-busy', 'false');
  expect(await gemsOf(player)).toEqual(before);

  // The answer to this one never comes.
  await swap(player, await bestSwap(player));
  await expect.poll(() => gemsOf(player)).not.toEqual(before);
  network.disconnect();
  await expect(grid(player)).toHaveAttribute('aria-busy', 'false');
  expect(await gemsOf(player)).toEqual(before);
});

test('with a mouse, only while its button is down', async ({ openPlayers }) => {
  const pages = await openPlayers(2);
  await start(pages);
  const [player] = pages;
  const { mouse } = player;
  await grid(player).evaluate((all) => all.scrollIntoView({ block: 'center' }));
  const box = (await grid(player).boundingBox())!;
  const cell = box.width / SIZE;
  // Out of the board at the top, where the button is released, and back.
  await mouse.move(box.x + cell / 2, box.y + 5);
  await mouse.down();
  await mouse.move(box.x + cell / 2, box.y - 5);
  await mouse.up();
  await mouse.move(box.x + cell / 2, box.y + 2 * cell, { steps: 5 });
  await expect(player.getByRole('alert')).toHaveText('');
  await expect(player.getByText('No swap yet.')).toHaveCount(2);

  const { from, to } = await bestSwap(player);
  const middle = (index: number) =>
    [
      box.x + ((index % SIZE) + 0.5) * cell,
      box.y + (Math.floor(index / SIZE) + 0.5) * cell,
    ] as const;
  await mouse.move(...middle(from));
  await mouse.down();
  await mouse.move(...middle(to), { steps: 5 });
  await mouse.up();
  await expect(player.getByText('No swap yet.')).toHaveCount(1);
});

test('by keyboard, and without movement', async ({ openPlayers }) => {
  const pages = await openPlayers(2, { reducedMotion: 'reduce' });
  await start(pages);
  const [player] = pages;
  const { from, to } = await bestSwap(player);
  await recordEffects(player);
  await cells(player).first().focus();
  for (let i = 0; i < from % SIZE; i++) await player.keyboard.press('ArrowRight');
  for (let i = 0; i < Math.floor(from / SIZE); i++) await player.keyboard.press('ArrowDown');
  await expect(cells(player).nth(from)).toBeFocused();
  await player.keyboard.press('Enter');
  await expect(cells(player).nth(from)).toHaveAttribute('aria-selected', 'true');
  await player.keyboard.press(to === from + 1 ? 'ArrowRight' : 'ArrowDown');
  await player.keyboard.press('Enter');
  await expect(player.getByText('No swap yet.')).toHaveCount(1);
  await expect(cells(player).nth(to)).toBeFocused();
  const moving = await player.locator('.match3-battle-gems > div').evaluateAll(
    (gems) => gems.filter((gem) => getComputedStyle(gem).transitionDuration !== '0s').length,
  );
  expect(moving).toBe(0);
  await expect(grid(player)).toHaveAttribute('aria-busy', 'false');
  expect(await movementOf(player)).toEqual([]);
});

for (const [screen, width, height] of [
  ['a laptop', 1280, 800],
  ['a phone', 390, 844],
  ['a small phone', 320, 900],
] as const) {
  test(`both players fit on ${screen} without scrolling`, async ({ openPlayers }) => {
    const pages = await openPlayers(2, { viewport: { width, height } });
    // A choice from a wide screen changes nothing on a phone, where it is hidden.
    if (screen !== 'a laptop') {
      await pages[0].addInitScript(() => localStorage.setItem('match3-battle.layout', 'right large'));
    }
    await open(pages);
    const [player] = pages;
    await expect(player.getByRole('checkbox', { name: /^My board/ })).toHaveCount(
      screen === 'a laptop' ? 2 : 0,
    );
    await expect(player.locator('.match3-battle-empty')).toHaveCount(2);
    for (const board of await player.locator('.match3-battle-empty').all()) {
      await expect(board).toBeInViewport({ ratio: 1 });
    }
    const total = await player.locator('html').evaluate((html) => html.scrollWidth);
    expect(total).toBeLessThanOrEqual(width);
    for (const page of pages) await button(page, 'Ready').click();
    await expect(grid(player)).toHaveAttribute('aria-disabled', 'false');
    const other = player.getByRole('img', { name: /^Gems/ });
    const parts = [
      grid(player),
      other,
      player.getByRole('timer'),
      ...(await player.locator('.match3-battle-bars, .match3-battle-charge').all()),
    ];
    expect(parts).toHaveLength(7);
    for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });
    const [mine, theirs] = [(await grid(player).boundingBox())!, (await other.boundingBox())!];
    if (screen === 'a laptop') {
      expect(mine.width).toBeCloseTo(theirs.width, 0);
      expect(mine.x).toBeLessThan(theirs.x);
      expect(mine.width).toBeGreaterThan(400);
    } else {
      expect(mine.width).toBeGreaterThan(1.9 * theirs.width);
      expect(mine.y).toBeGreaterThan(theirs.y);
    }

    // The boards stay as they are when a lot happens at once.
    await player.locator('.match3-battle-move').evaluateAll((all) => {
      for (const move of all) {
        move.textContent =
          'Fire: 12 damage, 4 blocked. Metal: 12 damage. Wood: +12 health. Combo of 4. New board.';
      }
    });
    expect(await grid(player).boundingBox()).toEqual(mine);
    expect(await other.boundingBox()).toEqual(theirs);
  });
}

test('swipes on a small phone', async ({ openPlayers, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright can only swipe there');
  const viewport = { width: 320, height: 568 };
  const pages = await openPlayers(2, { viewport, hasTouch: true, isMobile: true });
  await start(pages);
  const [player] = pages;
  const total = await player.locator('html').evaluate((html) => html.scrollWidth);
  expect(total).toBeLessThanOrEqual(viewport.width);
  // With both players in sight.
  await player.locator('.match3-battle-players').evaluate((all) => all.scrollIntoView());
  for (const part of [grid(player), player.getByRole('img', { name: /^Gems/ })]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  const box = (await cells(player).first().boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);

  const { from, to } = await bestSwap(player);
  await swipe(cells(player).nth(from), cells(player).nth(to));
  await expect(player.getByText('No swap yet.')).toHaveCount(1);
  await expect(grid(player)).toHaveAttribute('aria-busy', 'false');
  // The swipe did not also choose a gem.
  await expect(grid(player).locator('[aria-selected=true]')).toHaveCount(0);

  // All of the board also fits with the phone on its side.
  await player.setViewportSize({ width: 667, height: 375 });
  await grid(player).evaluate((all) => all.scrollIntoView({ block: 'center' }));
  await expect(grid(player)).toBeInViewport({ ratio: 1 });
});

/** With real touches, which Playwright only has for taps. */
async function swipe(from: Locator, to: Locator) {
  const [start, end] = [(await from.boundingBox())!, (await to.boundingBox())!];
  const session = await from.page().context().newCDPSession(from.page());
  const at = (part: number) => [
    {
      x: start.x + start.width / 2 + (end.x - start.x) * part,
      y: start.y + start.height / 2 + (end.y - start.y) * part,
    },
  ];
  const event = 'Input.dispatchTouchEvent';
  await session.send(event, { type: 'touchStart', touchPoints: at(0) });
  for (const part of [0.3, 0.6, 0.9]) {
    await session.send(event, { type: 'touchMove', touchPoints: at(part) });
  }
  await session.send(event, { type: 'touchEnd', touchPoints: [] });
}
