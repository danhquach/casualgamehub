import { defaultConfig } from '@hub/game-sdk';
import type { ChosenGame, ErrorCode, RoomPlayer } from '@hub/protocol';
import { games } from '@hub/registry';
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
  bot: false,
};

const other: RoomPlayer = {
  ...me,
  playerId: '00000000-0000-4000-8000-000000000002',
  name: 'Calm Fox',
};

const yes = () => Promise.resolve(true);
const hub = {
  addBot: yes,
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
  game: ChosenGame | null = null,
) =>
  renderToStaticMarkup(
    <RoomPage
      me={me}
      room={{ code: 'BCDFGH', hostId, locked, players, game, match: null }}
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

test('bots are marked, and the host adds them while the game has a place', () => {
  const choose = (id: string): ChosenGame => ({
    id,
    config: defaultConfig(games.find((game) => game.id === id)!),
  });
  const bot = { ...other, name: 'Bot Fox', bot: true };
  const spies = choose('word-spies');
  expect(render(null)).not.toContain('Add a bot');
  const asHost = render(null, [me, bot], me.playerId, false, spies);
  expect(asHost).toContain('>bot<');
  expect(asHost).toContain('Add a bot');
  expect(asHost).toContain('Remove Bot Fox');
  expect(asHost).toContain('Bots are weak at this game');
  expect(render(null, [me], me.playerId, false, spies)).not.toContain('Bots are weak');
  expect(render(null, [me, other], other.playerId, false, spies)).not.toContain('Add a bot');
  const full = render(null, [me, bot], me.playerId, false, choose('sea-battle'));
  expect(full).toContain('No place for another bot');
});
