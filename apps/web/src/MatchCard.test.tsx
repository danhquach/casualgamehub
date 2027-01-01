import type { MatchInfo, RoomPlayer } from '@hub/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { endingOf, MatchCard } from './MatchCard';

const player = (n: number, name: string): RoomPlayer => ({
  playerId: `00000000-0000-4000-8000-00000000000${n}`,
  name,
  color: 'teal',
  avatar: 'otter',
  online: true,
  watching: false,
  bot: false,
});
const [ann, ben, cy] = [player(1, 'Ann'), player(2, 'Ben'), player(3, 'Cy')] as const;

const match = (change: Partial<MatchInfo> = {}): MatchInfo => ({
  matchId: '00000000-0000-4000-8000-000000000009',
  seats: [
    { id: 'seat-1', player: ann, status: 'online' },
    { id: 'seat-2', player: ben, status: 'online' },
  ],
  status: 'playing',
  winners: [],
  ...change,
});

const render = (info: MatchInfo, me: RoomPlayer = ann, isHost = false, players = [ann, ben, cy]) =>
  renderToStaticMarkup(
    <MatchCard
      {...{ me, isHost, match: info }}
      chosen={{ id: 'sea-battle', config: { turnSeconds: 60 } }}
      view={null}
      online
      players={players}
      onAct={() => Promise.resolve({ ok: true })}
      now={() => 0}
      onRematch={() => Promise.resolve(true)}
      onChangeGame={() => Promise.resolve(true)}
    />,
  );

const WATCHING = 'You are watching.';

test('someone without a seat, or who gave it up, is told that they watch', () => {
  expect(render(match())).not.toContain(WATCHING);
  expect(render(match(), cy)).toContain(WATCHING);
  const seats = [{ ...match().seats[0]!, status: 'left' as const }, match().seats[1]!];
  expect(render(match({ seats }))).toContain(WATCHING);
});

test('someone who chose to only watch is told how to play again', () => {
  expect(render(match(), cy)).toContain('You can play in the next match.');
  const players = [ann, ben, { ...cy, watching: true }];
  expect(render(match(), cy, false, players)).toContain('turn off “Only watch”.');
});

describe('the result', () => {
  const over = (winners: MatchInfo['winners']) => match({ status: 'over', winners });

  test.each<[string, MatchInfo, RoomPlayer]>([
    ['You won!', over(['seat-1']), ann],
    ['You lost. Ann won.', over(['seat-1']), ben],
    ['Ann won.', over(['seat-1']), cy],
    ['Ann and Ben won.', over(['seat-1', 'seat-2']), cy],
    ['It is a draw.', over([]), ann],
    ['A mistake in the game ended this match.', match({ status: 'failed' }), ann],
  ])('%s', (text, info, me) => {
    expect(render(info, me)).toContain(`${text}</h2>`);
  });

  test('is an ending only for who played', () => {
    expect(endingOf(over(['seat-1']), 'seat-1')).toBe('won');
    expect(endingOf(over(['seat-1']), 'seat-2')).toBe('lost');
    expect(endingOf(over(['seat-1']))).toBe('over');
    expect(endingOf(over([]), 'seat-1')).toBe('over');
  });

  test('does not play again for someone who comes later', () => {
    const html = render(over(['seat-1']));
    expect(html).not.toContain('See the board');
    expect(html).not.toContain('inert');
    expect(html).toContain('stage over');
  });

  test('names are shown as text', () => {
    const seats = [{ ...match().seats[0]!, player: { ...ann, name: '<b>x</b>' } }];
    const html = render({ ...over(['seat-1']), seats }, ben);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; won.');
  });

  test('only the host gets the buttons for what comes next', () => {
    const asHost = render(over(['seat-1']), ann, true);
    expect(asHost).toContain('Rematch');
    expect(asHost).toContain('Change game');
    const asGuest = render(over(['seat-1']), ben, false, [ann, ben]);
    expect(asGuest).not.toContain('Rematch');
    expect(asGuest).toContain('Waiting for the host to start.');
    expect(render(match(), ann, true)).not.toContain('Rematch');
  });
});
