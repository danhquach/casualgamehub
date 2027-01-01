import type { ErrorCode, RoomPlayer } from '@hub/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RoomPage } from './RoomPage';

beforeEach(() => {
  const address = { origin: 'https://hub.example', pathname: '/hub/', hash: '#/r/x', search: '?y' };
  vi.stubGlobal('location', address);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const me: RoomPlayer = {
  playerId: '00000000-0000-4000-8000-000000000001',
  name: 'Brave Otter',
  color: 'teal',
  avatar: 'otter',
  online: true,
  watching: false,
};

const other: RoomPlayer = {
  ...me,
  playerId: '00000000-0000-4000-8000-000000000002',
  name: 'Calm Fox',
};

const yes = () => Promise.resolve(true);
const hub = {
  kick: yes,
  enterPassword: () => Promise.resolve(null),
  setPassword: yes,
  chooseGame: yes,
  startMatch: yes,
  setWatching: yes,
  act: () => Promise.resolve({ ok: true } as const),
  now: () => 0,
};

const render = (
  problem: ErrorCode | null,
  players = [me],
  hostId = me.playerId,
  locked = false,
) =>
  renderToStaticMarkup(
    <RoomPage
      me={me}
      room={{ code: 'BCDFGH', hostId, locked, players, game: null, match: null }}
      view={null}
      problem={problem}
      online
      onRetry={() => {}}
      hub={hub}
    />,
  );

test.each<[ErrorCode, string]>([
  ['room_not_found', 'This room does not exist'],
  ['room_full', 'This room is full.'],
  ['kicked', 'The host removed you from this room.'],
  ['rate_limited', 'Too many tries.'],
  ['internal', 'Something went wrong.'],
])('%s shows a clear message instead of the room', (problem, message) => {
  const html = render(problem);
  expect(html).toContain(message);
  expect(html).not.toContain('BCDFGH');
});

test('someone without the password is asked for it, and sees nothing of the room', () => {
  const html = render('password_needed', [me, other]);
  expect(html).toContain('This room has a password');
  expect(html).not.toContain('BCDFGH');
  expect(html).not.toContain('Calm Fox');
});

test('everyone sees that a room has a password, and only the host can change it', () => {
  expect(render(null)).toContain('Everyone can join this room.');
  expect(render(null)).toContain('Set a password');
  const asHost = render(null, [me, other], me.playerId, true);
  expect(asHost).toContain('Change password');
  expect(asHost).toContain('Remove password');
  const asGuest = render(null, [me, other], other.playerId, true);
  expect(asGuest).toContain('New players need the password.');
  expect(asGuest).not.toMatch(/(Set|Change|Remove) (a )?password/);
});

test('players without a connection are marked', () => {
  expect(render(null)).not.toContain('offline');
  expect(render(null, [{ ...me, online: false }])).toContain('offline');
});

test('the host is marked, and only the host can remove others', () => {
  const asHost = render(null, [me, other]);
  expect(asHost.match(/>host</g)).toHaveLength(1);
  expect(asHost).toContain('Remove Calm Fox');
  expect(asHost).not.toContain('Remove Brave Otter');
  expect(render(null, [me, other], other.playerId)).not.toContain('Remove');
});

test('the link to share has the room code and nothing else from the address bar', () => {
  expect(render(null)).toContain('value="https://hub.example/hub/#/r/BCDFGH"');
});

test('a name cannot add attributes to the button for removing the player', () => {
  const html = render(null, [me, { ...other, name: '" onfocus="x' }]);
  expect(html).toContain('aria-label="Remove &quot; onfocus=&quot;x"');
});

test('names are shown as text', () => {
  const html = render(null, [{ ...me, name: '<b>x</b>' }]);
  expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(html).not.toContain('<b>');
});

test('the host chooses the game, and the others see that', () => {
  expect(render(null)).toContain('Choose a game');
  const asGuest = render(null, [me, other], other.playerId);
  expect(asGuest).toContain('The host is choosing a game.');
  expect(asGuest).not.toContain('<select');
});

test('players who only watch are marked', () => {
  expect(render(null)).not.toContain('>watching<');
  expect(render(null, [{ ...me, watching: true }])).toContain('>watching<');
});
