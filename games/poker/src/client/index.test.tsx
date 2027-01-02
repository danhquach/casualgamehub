import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { PlayerView, View } from '../view';
import Poker from './index';

const seat = (number: number): SeatId => `seat-${number}`;
const player = (number: number, change: Partial<PlayerView> = {}): PlayerView => ({
  seat: seat(number),
  place: null,
  away: false,
  stack: 990,
  bet: 10,
  folded: false,
  did: 'call',
  cards: null,
  category: null,
  ...change,
});
const players = [player(1, { cards: [50, 51] }), player(2), player(3, { place: 3, folded: true })];
const seats = players.map(({ seat: id }): SeatInfo => {
  return { id, name: `<b>${id}</b>`, avatar: '🦦', color: '#fff', status: 'online' };
});
const view: View = {
  phase: 'playing',
  handNumber: 4,
  players,
  button: seat(3),
  blinds: { small: 10, big: 20 },
  blindsDoubleAt: 90_000,
  street: 'preflop',
  board: [],
  pots: [],
  last: null,
  turn: seat(1),
  options: { call: 10, raise: { min: 40, max: 1000 } },
  endsAt: 1000,
};

const render = (mySeat: SeatId | null, change: Partial<View> = {}, now = 0) =>
  renderToStaticMarkup(
    <Poker
      view={{ ...view, ...change }}
      mySeat={mySeat}
      seats={seats}
      active
      send={() => Promise.resolve({ ok: true })}
      now={() => now}
      holdResult={() => {}}
    />,
  );

test('names are shown as text', () => {
  const html = render(seat(2), { options: null });
  expect(html).not.toContain('<b>');
  expect(html).toContain('Waiting for &lt;b&gt;seat-1&lt;/b&gt;.');
});

test('only the player whose turn it is can bet', () => {
  const mine = render(seat(1));
  expect(mine).toContain('type="range"');
  expect(mine).toContain('Raise to 40');
  expect(mine).toContain('Call 10');
  const other = render(seat(2), { options: null });
  expect(other).not.toContain('type="range"');
  expect(other.match(/aria-disabled="true"/g)).toHaveLength(2);
  // Not for spectators and who is out.
  for (const id of [seat(3), null]) expect(render(id, { options: null })).not.toContain('<button');
});

test('no bet if the player can only call', () => {
  const html = render(seat(1), { options: { call: 10, raise: null } });
  expect(html).not.toContain('type="range"');
  expect(html).toContain('Call 10');
});

test('says that the chips have no value, and when the blinds double', () => {
  expect(render(null)).toContain('double in 2 min. Play chips only, with no cash value.');
  expect(render(null, {}, 90_000)).toContain('double in the next hand.');
  expect(render(null, { blindsDoubleAt: null })).toContain('Blinds 10 and 20. Play chips');
});

test('says whose pots they are, and when the next hand begins', () => {
  const pots = [
    { amount: 60, seats: [seat(1), seat(2)] },
    { amount: 20, seats: [seat(2)] },
  ];
  const playing = render(null, { pots });
  expect(playing).toContain('Main pot: 60, for &lt;b&gt;seat-1');
  expect(playing).toContain('Time left: 0:01');
  const result = render(null, { pots, phase: 'result', turn: null, options: null });
  expect(result).toContain('Side pot: 20, won by &lt;b&gt;seat-2');
  expect(result).toContain('Next hand in: 0:01');
});

test('the dealer button can be at the place of someone who is out', () => {
  const html = render(null);
  expect(html).toMatch(/seat-3[^/]*\/b&gt;<\/p><p class="poker-dealer">Dealer<\/p><p>3rd place/);
  expect(html.match(/Dealer/g)).toHaveLength(1);
});

test('says who is out in which place, until the final standings do', () => {
  expect(render(seat(3), { options: null })).toContain('You are out, in 3rd place.');
  for (const id of [seat(1), null]) expect(render(id)).not.toContain('You are out');
});

test('someone who missed turns can say that they are back', () => {
  const away = [player(1, { away: true }), ...players.slice(1)];
  expect(render(seat(1), { players: away })).toContain('I am back');
  expect(render(seat(2), { players: away })).not.toContain('I am back');
  expect(render(seat(1))).not.toContain('I am back');
});

test('after the match, the final standings', () => {
  const places = [player(1, { place: 2 }), player(2, { place: 1 }), players[2]!];
  const over = { phase: 'over', turn: null, options: null, endsAt: null } as const;
  const html = render(seat(1), { ...over, players: places });
  expect(html).toMatch(/1st place: .*seat-2.*2nd place: .*seat-1.*3rd place: .*seat-3/);
  expect(html).not.toContain('<button');
});

test('the seat and the buttons of the player on turn stand out, with the time', () => {
  const mine = render(seat(1));
  expect(mine).toMatch(/class="turn-sign act"/);
  expect(mine).toContain('class="poker-actions turn"');
  expect(mine).toContain('Your move: 0:01');
  const other = render(seat(2), { options: null });
  expect(other).not.toMatch(/turn-sign act|poker-actions turn|Your move/);
});

test('who won is marked with the amount', () => {
  const pots = [
    { amount: 1600, seats: [seat(1), seat(2)] },
    { amount: 20, seats: [seat(2)] },
  ];
  const html = render(null, { pots, phase: 'result', turn: null, options: null });
  expect(html.match(/<p class="poker-won">[^<]*/g)).toEqual([
    '<p class="poker-won">🏆 Shares 1,600',
    '<p class="poker-won">🏆 Won 20, Shares 1,600',
  ]);
  expect(render(null, { pots })).not.toContain('poker-won');
});

test('cards are dealt at the start of a match, and not when the page is opened later', () => {
  expect(render(seat(1), { handNumber: 1 })).toContain('poker-card back dealt');
  expect(render(seat(1))).not.toContain('dealt');
});
