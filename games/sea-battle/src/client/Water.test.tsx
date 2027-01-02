import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Board } from '../view';
import { Water } from './Water';

const render = (board: Partial<Board>, props: Partial<ComponentProps<typeof Water>> = {}) =>
  renderToStaticMarkup(
    <Water
      title="Bob's ships"
      icon="🎯"
      home={false}
      aim={null}
      board={{ ready: true, missed: 0, shots: [], ships: [], ...board }}
      lastShot={null}
      onShoot={null}
      {...props}
    />,
  );
const count = (html: string, text: string) => html.split(text).length - 1;

test('a ship is one picture, in the cell it starts in', () => {
  const html = render({ ships: [{ index: 1, cell: 12, vertical: true, sunk: false }] });
  expect(count(html, 'class="sea-battle-ship')).toBe(1);
  expect(html).toMatch(/aria-label="C2, Galleon"[^>]*><span class="sea-battle-ship Galleon vertical *"/);
  expect(count(html, ', Galleon"')).toBe(4);
});

test('a hit tells nothing about a ship that is not known', () => {
  const html = render({ shots: [{ cell: 0, hit: true }, { cell: 1, hit: false }] });
  expect(html).not.toContain('sea-battle-ship');
  expect(html).toMatch(/aria-label="A1, hit"[^>]*><span class="sea-battle-mark hit" aria-hidden/);
  expect(html).toMatch(/aria-label="B1, miss"[^>]*><span class="sea-battle-mark miss" aria-hidden/);
});

test('the boards look different, and so does the one that is shot at', () => {
  expect(render({}, { home: true, aim: 'away' })).toContain('class="sea-battle-water home away"');
  expect(render({}, { home: false, aim: 'here' })).toContain('class="sea-battle-water enemy here"');
});

test('a shot has an effect only when it is new', () => {
  const ship = { index: 4, cell: 0, vertical: false, sunk: true };
  const shots = [{ cell: 1, hit: true }];
  const effects = (isNew: boolean, hit: boolean, sunkShip: number | null) => {
    const lastShot = { by: 'seat-1' as const, cell: 1, hit, sunkShip, isNew };
    const html = render({ shots, ships: sunkShip === null ? [] : [ship] }, { lastShot });
    expect(html).toContain('last shot');
    return [/sea-battle-effect (\w+)/.exec(html)?.[1], html.includes('sinking')];
  };
  expect(effects(true, false, null)).toEqual(['miss', false]);
  expect(effects(true, true, null)).toEqual(['hit', false]);
  expect(effects(true, true, 4)).toEqual(['sunk', true]);
  expect(effects(false, true, 4)).toEqual([undefined, false]);
});
