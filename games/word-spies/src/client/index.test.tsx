import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Player, View } from '../view';
import WordSpies from './index';

const seat = (number: number): SeatId => `seat-${number}`;
const players: Player[] = [
  { seat: seat(1), team: 'sun', role: 'spymaster', online: true },
  { seat: seat(2), team: 'sun', role: 'guesser', online: true },
  { seat: seat(3), team: 'moon', role: 'spymaster', online: false },
  { seat: seat(4), team: 'moon', role: 'guesser', online: true },
];
const seats = players.map(({ seat: id }): SeatInfo => {
  return { id, name: `<b>${id}</b>`, avatar: '🦦', color: '#fff', status: 'online' };
});

const view: View = {
  phase: 'guess',
  players,
  cards: [
    { word: 'boat', revealed: true, kind: 'sun' },
    { word: 'tree', revealed: false, kind: null },
  ],
  remaining: { sun: 8, moon: 8 },
  turn: 'sun',
  clues: [{ team: 'sun', word: 'water', number: 2, guesses: [0] }],
  guessesLeft: 2,
  missed: { sun: 0, moon: 0 },
  endsAt: 1000,
  winner: null,
  end: null,
};

const render = (mySeat: SeatId | null, change: Partial<View> = {}) =>
  renderToStaticMarkup(
    <WordSpies
      view={{ ...view, ...change }}
      mySeat={mySeat}
      seats={seats}
      active
      send={() => Promise.resolve({ ok: true })}
      now={() => 0}
      holdResult={() => {}}
    />,
  );

test('names are shown as text, with what the player is', () => {
  const html = render(seat(2));
  expect(html).not.toContain('<b>');
  expect(html).toContain('&lt;b&gt;seat-1&lt;/b&gt;<span class="muted"> (spymaster)');
  expect(html).toContain('&lt;b&gt;seat-2&lt;/b&gt;<span class="muted"> (you)');
  expect(html).toContain('&lt;b&gt;seat-3&lt;/b&gt;<span class="muted"> (spymaster, offline)');
});

test('only guessers get buttons on the cards', () => {
  const tree = /<button[^>]*><span class="word-spies-word">tree/;
  expect(render(seat(2))).toMatch(tree);
  expect(render(seat(4))).toMatch(tree);
  expect(render(seat(1))).not.toMatch(tree);
  expect(render(null)).not.toMatch(tree);
});

test('only the spymaster whose turn it is can give a clue', () => {
  expect(render(seat(1), { phase: 'clue' })).toContain('<form');
  expect(render(seat(1))).not.toContain('<form');
  for (const other of [seat(2), seat(3), seat(4), null]) {
    expect(render(other, { phase: 'clue' })).not.toContain('<form');
  }
});

test('teammates can take over when the spymaster left', () => {
  const left = { players: players.slice(1) };
  expect(render(seat(2), left)).toContain('Become the spymaster');
  for (const other of [seat(4), null]) {
    expect(render(other, left)).not.toContain('Become the spymaster');
  }
});

test('in the setup, the place of a spymaster is only free while they are offline', () => {
  const html = render(seat(4), { phase: 'setup', cards: [], clues: [], turn: null });
  const buttons = html.match(/<button[^>]*>Join as spymaster/g)!;
  expect(buttons.map((button) => button.includes('aria-disabled="true"'))).toEqual([true, false]);
  const spectator = render(null, { phase: 'setup', cards: [], clues: [], turn: null });
  expect(spectator).not.toContain('<button');
});
