import type { ErrorCode, OpenRoom } from '@hub/protocol';
import { games } from '@hub/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { GamePage } from './GamePage';

const open: OpenRoom = { code: 'BCDFGH', host: 'Brave Otter', players: 1, playing: false, locked: false };

const render = (rooms: readonly OpenRoom[] | null, problem: ErrorCode | null = null) =>
  renderToStaticMarkup(<GamePage game={games[0]!} {...{ rooms, problem }} onCreate={() => {}} />);

test('says whether there are rooms', () => {
  expect(render(null)).toContain('Looking for rooms…');
  expect(render([])).toContain('Nobody has an open room.');
  expect(render([open])).toContain('One room.');
  expect(render([open, { ...open, code: 'GHJKMN' }])).toContain('2 rooms.');
});

test('a room can be joined, or watched during a match', () => {
  const waiting = render([open]);
  expect(waiting).toContain('1 player<');
  expect(waiting).toContain('aria-label="Join Brave Otter, room BCDFGH"');
  const playing = render([{ ...open, players: 2, playing: true }]);
  expect(playing).toContain('2 players<');
  expect(playing).toContain('aria-label="Watch Brave Otter, room BCDFGH"');
});

test('names are shown as text', () => {
  const html = render([{ ...open, host: '"><img src=x onerror=alert(1)>' }]);
  expect(html).not.toContain('<img src=x');
  expect(html).toContain('aria-label="Join &quot;&gt;&lt;img src=x onerror=alert(1)&gt;, room');
});

test('says why a room could not be made', () => {
  expect(render([], 'rate_limited')).toContain('Too many tries.');
});

test('a room with a password is marked', () => {
  expect(render([open])).not.toContain('🔒');
  const html = render([{ ...open, locked: true }]);
  expect(html).toContain('🔒');
  expect(html).toContain('aria-label="Join Brave Otter, room BCDFGH, password needed"');
});
