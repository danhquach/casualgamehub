import type { SeatId } from '@hub/game-sdk';
import { expect, test } from 'vitest';
import type { Board, View } from '../view';
import { cellName, lastShotText, missedText, statusText, timeText } from './text';

const ANN: SeatId = 'seat-1';
const BEN: SeatId = 'seat-2';
const nameOf = (seat: SeatId) => (seat === ANN ? 'Ann' : 'Ben');

const board = (change: Partial<Board> = {}): Board => ({
  ready: true,
  shots: [],
  ships: [],
  missed: 0,
  ...change,
});

const view = (change: Partial<View> = {}): View => ({
  phase: 'playing',
  boards: { [ANN]: board(), [BEN]: board() },
  turn: ANN,
  endsAt: 0,
  lastShot: null,
  winner: null,
  end: null,
  ...change,
});

test('cells are named by column and row', () => {
  expect([0, 9, 31, 99].map(cellName)).toEqual(['A1', 'J1', 'B4', 'J10']);
});

test('the time left', () => {
  expect([65_000, 60_000, 900, 0, -5000].map(timeText)).toEqual([
    '1:05',
    '1:00',
    '0:01',
    '0:00',
    '0:00',
  ]);
});

test('who has to do something', () => {
  const placing = (ann: boolean, ben: boolean) =>
    view({
      phase: 'placing',
      turn: null,
      boards: { [ANN]: board({ ready: ann }), [BEN]: board({ ready: ben }) },
    });
  expect(statusText(placing(false, false), ANN, nameOf)).toBe('Place your ships.');
  expect(statusText(placing(true, false), ANN, nameOf)).toBe('Waiting for Ben to place the ships.');
  expect(statusText(placing(false, false), null, nameOf)).toBe(
    'Waiting for Ann and Ben to place the ships.',
  );
  expect(statusText(view(), ANN, nameOf)).toContain('Your turn.');
  expect(statusText(view(), BEN, nameOf)).toBe("Ann's turn.");
});

test('how the match ended', () => {
  const over = (end: View['end']) => view({ phase: 'over', turn: null, winner: ANN, end });
  expect(statusText(over('sunk'), ANN, nameOf)).toBe("Ben's ships are all sunk.");
  expect(statusText(over('sunk'), BEN, nameOf)).toBe('Your ships are all sunk.');
  expect(statusText(over('left'), ANN, nameOf)).toBe('Ben left.');
  expect(statusText(over('too-slow'), null, nameOf)).toBe('Ben let 3 turns pass.');
  expect(statusText(over('too-slow'), BEN, nameOf)).toBe('You let 3 turns pass.');
});

test('the last shot', () => {
  const shot = (hit: boolean, sunkShip: number | null) =>
    view({ lastShot: { by: ANN, cell: 31, hit, sunkShip } });
  expect(lastShotText(view(), ANN, nameOf)).toBe('');
  expect(lastShotText(shot(false, null), ANN, nameOf)).toBe('You shot at B4 and missed.');
  expect(lastShotText(shot(true, null), BEN, nameOf)).toBe('Ann shot at B4 and hit.');
  expect(lastShotText(shot(true, 1), null, nameOf)).toBe('Ann shot at B4 and sank the Galleon.');
});

test('a player is warned before losing by waiting, and only that player', () => {
  const missed = (count: number) => view({ boards: { [ANN]: board({ missed: count }), [BEN]: board() } });
  expect(missedText(missed(0), ANN)).toBe('');
  expect(missedText(missed(1), ANN)).toBe('You let 1 turn pass. At 3 in a row you lose.');
  expect(missedText(missed(2), ANN)).toContain('2 turns in a row');
  expect(missedText(missed(2), BEN)).toBe('');
  expect(missedText(missed(2), null)).toBe('');
});
