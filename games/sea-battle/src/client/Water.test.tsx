import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Board } from '../view';
import { Water } from './Water';

const render = (board: Partial<Board>) =>
  renderToStaticMarkup(
    <Water
      title="Bob's ships"
      board={{ ready: true, missed: 0, shots: [], ships: [], ...board }}
      lastShot={null}
      onShoot={null}
    />,
  );
const count = (html: string, text: string) => html.split(text).length - 1;

test('a ship is one picture, in the cell it starts in', () => {
  const html = render({ ships: [{ index: 1, cell: 12, vertical: true, sunk: false }] });
  expect(count(html, 'class="sea-battle-ship')).toBe(1);
  expect(html).toMatch(/aria-label="C2, Galleon"[^>]*><span class="sea-battle-ship Galleon vertical"/);
  expect(count(html, ', Galleon"')).toBe(4);
});

test('a hit tells nothing about a ship that is not known', () => {
  const html = render({ shots: [{ cell: 0, hit: true }, { cell: 1, hit: false }] });
  expect(html).not.toContain('sea-battle-ship');
  expect(html).toMatch(/aria-label="A1, hit"[^>]*><span class="sea-battle-mark hit" aria-hidden/);
  expect(html).toMatch(/aria-label="B1, miss"[^>]*><span class="sea-battle-mark miss" aria-hidden/);
});
