import type { ErrorCode, RoomPlayer } from '@hub/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { RoomPage } from './RoomPage';

const me: RoomPlayer = {
  playerId: '00000000-0000-4000-8000-000000000001',
  name: 'Brave Otter',
  color: 'teal',
  avatar: 'otter',
  online: true,
};

const render = (problem: ErrorCode | null, players: RoomPlayer[] = [me]) =>
  renderToStaticMarkup(
    <RoomPage me={me} room={{ code: 'BCDFGH', players }} problem={problem} onRetry={() => {}} />,
  );

test.each<[ErrorCode, string]>([
  ['room_not_found', 'This room does not exist.'],
  ['room_full', 'This room is full.'],
  ['rate_limited', 'Too many tries.'],
  ['internal', 'Something went wrong.'],
])('%s shows a clear message instead of the room', (problem, message) => {
  const html = render(problem);
  expect(html).toContain(message);
  expect(html).not.toContain('BCDFGH');
});

test('players without a connection are marked', () => {
  expect(render(null)).not.toContain('offline');
  expect(render(null, [{ ...me, online: false }])).toContain('offline');
});

test('names are shown as text', () => {
  const html = render(null, [{ ...me, name: '<b>x</b>' }]);
  expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(html).not.toContain('<b>');
});
