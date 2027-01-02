import type { SeatId, SeatInfo } from '@hub/game-sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Kind, Player, View } from '../view';
import { Board } from './Board';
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
      setResultLook={() => {}}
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

test('the sign has the team on turn, and stands out for who must act', () => {
  const sign = (mySeat: SeatId | null, change: Partial<View> = {}) =>
    /<div class="(\w*)"><div class="turn-sign (act)?"/.exec(render(mySeat, change))!.slice(1);
  expect(sign(seat(2))).toEqual(['sun', 'act']);
  for (const other of [seat(1), seat(3), seat(4), null]) expect(sign(other)).toEqual(['sun', undefined]);
  expect(sign(seat(1), { phase: 'clue' })).toEqual(['sun', 'act']);
  expect(sign(seat(4), { turn: 'moon' })).toEqual(['moon', 'act']);
  expect(sign(seat(2), { phase: 'clue', players: players.slice(1) })).toEqual(['sun', 'act']);
});

test('the score of both teams is above the cards, with the own team', () => {
  const html = render(seat(4), { remaining: { sun: 8, moon: 1 } });
  const [score] = /<ul class="word-spies-score".*?<\/ul>/.exec(html)!;
  expect(score).toContain('<strong>Sun</strong>: 8 agents to find');
  expect(score).toContain('<strong>Moon</strong> (your team): 1 agent to find');
  expect(html.indexOf(score)).toBeLessThan(html.indexOf('word-spies-board'));
});

test('each kind of card turns over with its own effect, and only when it is new', () => {
  const effects = (kind: Kind | null, revealed = true, reveal = true) => {
    const html = renderToStaticMarkup(
      <Board
        cards={[
          { word: 'boat', revealed, kind },
          { word: 'tree', revealed: false, kind: 'assassin' },
        ]}
        chosen={null}
        onChoose={null}
        reveal={reveal ? { card: 0, team: 'sun' } : null}
        active={false}
      />,
    );
    return html.match(/word-spies-effect \w+/g)?.map((name) => name.split(' ')[1]) ?? [];
  };
  expect(effects('sun')).toEqual(['right']);
  expect(effects('moon')).toEqual(['wrong']);
  expect(effects('neutral')).toEqual(['nobody']);
  expect(effects('assassin')).toEqual(['deadly']);
  expect(effects('sun', true, false)).toEqual([]);
  // It is not in the card itself, which is another element once a guesser does not guess any more.
  for (const onChoose of [null, () => {}]) {
    const html = renderToStaticMarkup(
      <Board
        cards={[{ word: 'tree', revealed: true, kind: 'sun' }]}
        chosen={null}
        onChoose={onChoose}
        reveal={{ card: 0, team: 'sun' }}
        active={false}
      />,
    );
    expect(html).toMatch(/<li class="turning"><(div|button).*<\/\1><span class="word-spies-effect right"/);
  }
  // What is behind a card that is not revealed never shows in an effect.
  expect(effects('assassin', false)).toEqual([]);
  expect(effects(null, false)).toEqual([]);
  expect(render(seat(2))).not.toContain('word-spies-effect');
});
