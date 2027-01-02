import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { GameClient, SeatId, SeatInfo } from '../index';
import { seededRng } from '../rng';
import { game as counter, TURN_MS, type Action, type State, type View } from './counter';
import CounterClient from './CounterClient';

const seats: SeatId[] = ['seat-1', 'seat-2', 'seat-3'];
const at = (now: number) => ({ now, rng: seededRng('counter') });
const start = (): State => ({
  ...counter.setup(at(0), seats, { target: 10 }),
  lucky: { 'seat-1': 3, 'seat-2': 1, 'seat-3': 2 },
});

function play(state: State, seat: SeatId, add: number): State {
  const result = counter.applyAction(at(0), state, seat, { add });
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

test('players take turns until one reaches the target', () => {
  let state = play(start(), 'seat-1', 3);
  expect(state.total).toBe(6);
  expect(counter.applyAction(at(0), state, 'seat-1', { add: 1 }).ok).toBe(false);
  state = play(state, 'seat-2', 3);
  expect(counter.outcome(state)).toBeNull();
  state = play(state, 'seat-3', 1);
  expect(counter.outcome(state)).toEqual({ winners: ['seat-3'] });
  expect(counter.deadline(state)).toBeNull();
  expect(counter.applyAction(at(0), state, 'seat-1', { add: 1 }).ok).toBe(false);
});

test('a turn that takes too long is skipped, with a new deadline', () => {
  const state = start();
  const { id, at: time } = counter.deadline(state)!;
  expect(time).toBe(TURN_MS);
  const next = counter.onDeadline(at(time), state, id);
  expect(next.turn).toBe('seat-2');
  expect(counter.deadline(next)).toEqual({ id: 'turn-2', at: 2 * TURN_MS });
});

test('a player who leaves is out, and the last one left wins', () => {
  let state = counter.onSeatStatus(at(0), start(), 'seat-1', 'left');
  expect(state.turn).toBe('seat-2');
  expect(counter.outcome(state)).toBeNull();
  state = counter.onSeatStatus(at(0), state, 'seat-3', 'left');
  expect(counter.outcome(state)).toEqual({ winners: ['seat-2'] });
});

test('only the player sees their lucky number', () => {
  expect(counter.viewFor(start(), 'seat-1').lucky).toBe(3);
  expect(counter.viewFor(start(), 'seat-2').lucky).toBe(1);
  expect(counter.viewFor(start(), 'spectator').lucky).toBeNull();
});

test.each([{}, { add: 0 }, { add: 4 }, { add: 1.5 }, { add: '1' }, { add: 1, seat: 'seat-2' }])(
  'the schema refuses %j',
  (action) => {
    expect(counter.actionSchema.safeParse(action).success).toBe(false);
  },
);

test('the screen shows whose turn it is', () => {
  const Client: GameClient<View, Action> = CounterClient;
  const names: SeatInfo[] = seats.map((id, i) => ({
    id,
    name: ['Ann', 'Ben', 'Cy'][i]!,
    avatar: '🦦',
    color: '#fff',
    status: 'online',
  }));
  const render = (mySeat: SeatId | null) =>
    renderToStaticMarkup(
      <Client
        view={counter.viewFor(start(), mySeat ?? 'spectator')}
        mySeat={mySeat}
        seats={names}
        active
        send={() => Promise.resolve({ ok: true })}
        now={() => 0}
        holdResult={() => {}}
        setResultLook={() => {}}
      />,
    );
  expect(render('seat-1')).toContain('Your turn');
  expect(render(null)).toContain('Ann&#x27;s turn');
});
