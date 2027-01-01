import type { ConfigOf, GameModule, SeatId } from '@hub/game-sdk';
import {
  game as counter,
  type Action,
  type manifest,
  type State,
  type View,
} from '@hub/game-sdk/fixtures/counter';
import { expect, test } from 'vitest';
import { checkBots, checkGame, type CheckOptions } from './index';

type Counter = GameModule<State, Action, View, ConfigOf<typeof manifest>>;

const options: CheckOptions<State, Action> = {
  act: (_state, _seat, rng) => ({ add: 1 + rng.int(3) }),
  secrets: (state) =>
    state.seats.map((seat) => ({
      knownBy: [seat],
      state: { ...state, lucky: { ...state.lucky, [seat]: (state.lucky[seat]! % 3) + 1 } },
    })),
};

const target = counter.manifest.settings.target!;

/** Checks the counter game with some parts replaced. */
const check = (broken: Partial<Counter>, other: Partial<typeof options> = {}) =>
  checkGame({ ...counter, ...broken }, { ...options, ...other });

test('a correct game passes', () => {
  expect(() => check({})).not.toThrow();
});

let calls = 0;
const seen = new Set<string>();

test.each<[string, RegExp, Partial<Counter>]>([
  [
    'state with a Set',
    /The state is not plain JSON/,
    { setup: (...args) => Object.assign(counter.setup(...args), { seen: new Set() }) },
  ],
  [
    'state with undefined',
    /The state is not plain JSON/,
    { setup: (...args) => Object.assign(counter.setup(...args), { last: undefined }) },
  ],
  [
    'a view with a Date',
    /A view is not plain JSON/,
    { viewFor: (...args) => Object.assign(counter.viewFor(...args), { ends: new Date(0) }) },
  ],
  [
    'Math.random()',
    /uses Math\.random\(\)/,
    { setup: (...args) => ({ ...counter.setup(...args), total: Math.floor(Math.random()) }) },
  ],
  [
    'Date.now()',
    /uses Date\.now\(\)/,
    { setup: (...args) => ({ ...counter.setup(...args), turnEndsAt: Date.now() }) },
  ],
  [
    'new Date()',
    /uses new Date\(\)/,
    { setup: (...args) => ({ ...counter.setup(...args), turnEndsAt: new Date().getTime() }) },
  ],
  [
    'crypto',
    /uses crypto/,
    {
      setup: (...args) => ({
        ...counter.setup(...args),
        total: crypto.getRandomValues(new Uint8Array(1))[0]! % 2,
      }),
    },
  ],
  [
    'Date()',
    /uses Date\(\)/,
    { setup: (...args) => ({ ...counter.setup(...args), turnEndsAt: Date().length }) },
  ],
  [
    'performance',
    /uses performance/,
    { setup: (...args) => ({ ...counter.setup(...args), turnEndsAt: performance.now() }) },
  ],
  [
    'a timer',
    /uses setTimeout\(\)/,
    {
      viewFor: (...args) => {
        setTimeout(() => {});
        return counter.viewFor(...args);
      },
    },
  ],
  [
    'chance in the schema',
    /uses Math\.random\(\)/,
    { actionSchema: counter.actionSchema.refine(() => Math.random() < 2) },
  ],
  [
    'a view that changes by itself',
    /another view of the same state/,
    { viewFor: (...args) => ({ ...counter.viewFor(...args), total: calls++ }) },
  ],
  [
    'an action that is only allowed the first time',
    /refuses an action it allowed before/,
    {
      applyAction: (ctx, state, seat, action) => {
        const key = JSON.stringify([state, seat, action]);
        if (seen.has(key)) return { ok: false, reason: 'Again?' };
        const result = counter.applyAction(ctx, state, seat, action);
        if (result.ok) seen.add(key);
        return result;
      },
    },
  ],
  [
    'memory outside the state',
    /gives another result when replayed/,
    {
      applyAction: (ctx, state, seat, action) => {
        const result = counter.applyAction(ctx, state, seat, action);
        if (result.ok) result.state.turnEndsAt += calls++;
        return result;
      },
    },
  ],
  [
    'a refused action that changes the state',
    /changes the state it is given/,
    {
      applyAction: (ctx, state, seat, action) => {
        const result = counter.applyAction(ctx, state, seat, action);
        if (!result.ok) state.total++;
        return result;
      },
    },
  ],
  [
    'an allowed action that changes the state it was given',
    /changes the state it is given/,
    {
      applyAction: (ctx, state, seat, action) => {
        const result = counter.applyAction(ctx, state, seat, action);
        if (result.ok) state.total++;
        return result;
      },
    },
  ],
  [
    'a refused action that uses chance',
    /uses ctx\.rng for an action it refuses/,
    {
      applyAction: (ctx, ...args) => {
        ctx.rng.int(2);
        return counter.applyAction(ctx, ...args);
      },
    },
  ],
  [
    'a refusal without a reason',
    /without a reason/,
    {
      applyAction: (...args) => {
        const result = counter.applyAction(...args);
        return result.ok ? result : { ok: false, reason: '' };
      },
    },
  ],
  [
    'a secret in the view of another player',
    /seat-\d can see a secret of seat-\d/,
    {
      viewFor: (state, viewer) => ({
        ...counter.viewFor(state, viewer),
        lucky: viewer === 'spectator' ? null : (state.lucky['seat-1'] ?? null),
      }),
    },
  ],
  [
    'a secret in the view of spectators',
    /spectator can see a secret of seat-1/,
    {
      viewFor: (state, viewer) => ({
        ...counter.viewFor(state, viewer),
        ...(viewer === 'spectator' && { lucky: state.lucky['seat-1'] ?? null }),
      }),
    },
  ],
  [
    'a secret in the order of keys',
    /seat-2 can see a secret of seat-1/,
    {
      viewFor: (state, viewer) => {
        const { lucky, ...rest } = counter.viewFor(state, viewer);
        return state.lucky['seat-1'] === 1 ? { lucky, ...rest } : { ...rest, lucky };
      },
    },
  ],
  [
    'a secret in the view after the match',
    /spectator can see a secret of seat-1/,
    {
      viewFor: (state, viewer) => ({
        ...counter.viewFor(state, viewer),
        ...(viewer === 'spectator' && state.winner && { lucky: state.lucky['seat-1'] ?? null }),
      }),
    },
  ],
  [
    'a deadline that is not plain JSON',
    /The deadline is not plain JSON/,
    { deadline: (state) => ({ id: 'turn', at: state.total > 0 ? NaN : state.turnEndsAt }) },
  ],
  [
    'an outcome that is not plain JSON',
    /The outcome is not plain JSON/,
    { outcome: ({ winner }) => winner && Object.assign([], { winners: [winner] }) },
  ],
  [
    'a deadline that stays after it has passed',
    /keeps the same deadline/,
    { onDeadline: (_ctx, state) => state },
  ],
  [
    'a deadline that moves but keeps its id',
    /another time but not another id/,
    { deadline: (state) => ({ id: 'turn', at: state.turnEndsAt }) },
  ],
  [
    'a default that is not an option',
    /default that is not one of its options/,
    {
      manifest: {
        ...counter.manifest,
        settings: { target: { ...target, default: 11 } },
      },
    },
  ],
  [
    'a winner who is not in the match',
    /names a winner twice, or one who is not in the match/,
    { outcome: ({ winner }) => winner && { winners: ['seat-9' as SeatId] } },
  ],
  [
    'a winner who is named twice',
    /names a winner twice, or one who is not in the match/,
    { outcome: ({ winner }) => winner && { winners: [winner, winner] } },
  ],
  ['a match without an end', /does not end within/, { outcome: () => null }],
])('%s is found', (_, message, broken) => {
  expect(() => check(broken, { maxSteps: 500 })).toThrow(message);
});

test.each<[string, RegExp, Partial<typeof options>]>([
  ['only refused', /never gave a legal action/, { act: () => ({ add: 1 }) }],
  ['only outside the schema', /that actionSchema refuses/, { act: () => ({ add: 9 }) }],
])('test actions that are %s are found', (_, message, other) => {
  const refuseAll: Partial<Counter> = {
    applyAction: () => ({ ok: false, reason: 'No.' }),
    outcome: () => ({ winners: [] }),
  };
  const broken = message.source.includes('legal') ? refuseAll : {};
  expect(() => check(broken, other)).toThrow(message);
});

test('a match that only ends when players leave is found', () => {
  const far = { value: 1_000_000, label: 'Out of reach' };
  const settings = { target: { ...target, options: [far], default: far.value } };
  // Enough steps for everyone but one to leave, in every match where they may.
  expect(() => check({ manifest: { ...counter.manifest, settings } })).toThrow(/does not end within/);
});

test('every option and every number of players is played', () => {
  // More options than matches are played by default.
  const options = Array.from({ length: 40 }, (_, i) => ({ value: i + 1, label: `${i + 1}` }));
  const played = { targets: new Set<number>(), players: new Set<number>() };
  check({
    manifest: { ...counter.manifest, settings: { target: { ...target, options } } },
    setup: (ctx, seats, config) => {
      played.targets.add(config.target);
      played.players.add(seats.length);
      return counter.setup(ctx, seats, config);
    },
  });
  expect(played.targets.size).toBe(options.length);
  expect(played.players.size).toBe(3);
});

test('test actions that are never refused are found', () => {
  // One player acts at a time, so only a seat out of turn can be refused.
  const allowAll: Partial<Counter> = {
    applyAction: (ctx, state, _seat, action) =>
      counter.applyAction(ctx, state, state.turn, action),
  };
  expect(() => check(allowAll)).toThrow(/never gave an action that was refused/);
});

test('secrets that are not really changed are found', () => {
  const unchanged = { secrets: (state: State) => [{ knownBy: [], state }] };
  expect(() => check({}, unchanged)).toThrow(/secrets\(\) changed nothing/);
  expect(() => check({}, { secrets: () => [] })).toThrow(/secrets\(\) never changed a secret/);
});

test('time and chance work again after a check', () => {
  expect(() => check({ setup: () => { throw new Error('broken'); } })).toThrow('broken');
  expect(Math.random()).toBeLessThan(1);
  expect(new Date().getTime()).toBeLessThanOrEqual(Date.now());
  expect(performance.now()).toBeGreaterThan(0);
  expect(crypto.randomUUID()).toHaveLength(36);
});

test('correct bots pass', () => {
  expect(() => checkBots(counter)).not.toThrow();
});

test.each<[string, RegExp, Partial<Counter>]>([
  ['plays when it is not its turn', /refused: It is not your turn/, { bot: (_ctx, _view, seat) => (seat === 'seat-2' ? move(1) : null) }],
  ['does nothing', /does not end/, { bot: () => null }],
  ['waits for a time that is no number', /not a number/, { bot: () => ({ ...move(1), waitMs: NaN }) }],
  ['uses Math.random()', /uses Math\.random\(\)/, { bot: () => move(Math.random()) }],
  [
    'waits while the game has no deadline',
    /all bots wait/,
    { bot: () => null, deadline: () => null },
  ],
])('finds a bot that %s', (_, problem, broken) => {
  expect(() => checkBots({ ...counter, ...broken }, { maxSteps: 500 })).toThrow(problem);
});

function move(add: number) {
  return { action: { add }, waitMs: 1 };
}
