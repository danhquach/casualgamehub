import type { SeatId, SeatStatus } from '@hub/game-sdk';
import { seededRng } from '@hub/game-sdk/rng';
import { checkBots, checkGame } from '@hub/game-testkit';
import { describe, expect, test } from 'vitest';
import {
  CLUE_PATTERN,
  MAX_MISSED_TURNS,
  otherTeam,
  startProblem,
  TEAMS,
  type Action,
  type Kind,
  type Role,
  type Team,
} from '../view';
import { game, SETUP_MS, type State } from './index';
import { words } from './words';

const TURN_MS = 120_000;
const seat = (number: number): SeatId => `seat-${number}`;
/** The spymasters of sun and moon, then their guessers, then one player too many for sun. */
const [S, M, SUN, MOON, EXTRA] = [1, 2, 3, 4, 5].map(seat) as [SeatId, SeatId, SeatId, SeatId, SeatId];

const ctx = (now = 0, seed = 'word-spies') => ({ now, rng: seededRng(seed) });
const setup = (count = 5): State =>
  game.setup(ctx(), Array.from({ length: count }, (_, i) => seat(i + 1)), { turnSeconds: 120 });

const refusal = (state: State, by: SeatId, action: Action) => {
  const result = game.applyAction(ctx(), state, by, action);
  return result.ok ? null : result.reason;
};

function act(state: State, by: SeatId, action: Action, now = 0): State {
  const result = game.applyAction(ctx(now), state, by, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

const join = (state: State, by: SeatId, team: Team, role: Role = 'guesser') =>
  act(state, by, { type: 'join', team, role });
const clue = (state: State, by: SeatId, number = 2, word = 'zzz') =>
  act(state, by, { type: 'clue', word, number });
const status = (state: State, of: SeatId, to: SeatStatus, now = 0) =>
  game.onSeatStatus(ctx(now), state, of, to);
const expire = (state: State, now = 0) => game.onDeadline(ctx(now), state, '');

function teams(): State {
  let state = join(setup(), S, 'sun', 'spymaster');
  state = join(state, M, 'moon', 'spymaster');
  state = join(join(state, SUN, 'sun'), MOON, 'moon');
  return join(state, EXTRA, 'sun');
}

/** A match where sun begins. The key: 9 sun, 8 moon, 7 neutral, then the assassin. */
function playing(): State {
  const kinds: Kind[] = [
    ...Array<Kind>(9).fill('sun'),
    ...Array<Kind>(8).fill('moon'),
    ...Array<Kind>(7).fill('neutral'),
    'assassin',
  ];
  const state = act(teams(), S, { type: 'start' });
  const cards = state.cards.map((card, i) => ({ ...card, word: words[i]!, kind: kinds[i]! }));
  return { ...state, turn: 'sun', cards };
}
const MOON_CARD = 9;
const NEUTRAL_CARD = 17;
const ASSASSIN_CARD = 24;

/** Sun has a clue for two and may guess three times. */
const guessing = () => clue(playing(), S);
const guess = (state: State, by: SeatId, ...cards: number[]) =>
  cards.reduce((next, card) => act(next, by, { type: 'guess', card }), state);

/** Reveals cards without playing. */
const reveal = (state: State, ...revealed: number[]): State => ({
  ...state,
  cards: state.cards.map((card, i) => (revealed.includes(i) ? { ...card, revealed: true } : card)),
});

test('keeps to the contract', () => {
  checkGame(game, {
    matches: 12,
    act({ phase, players, cards, turn }, by, rng): Action {
      const index = players.findIndex((player) => player.seat === by);
      const me = players[index];
      if (phase === 'setup') {
        if (startProblem(players) === null) return { type: 'start' };
        return { type: 'join', team: TEAMS[index % 2]!, role: index < 2 ? 'spymaster' : 'guesser' };
      }
      if (rng.int(10) === 0) return { type: rng.int(2) ? 'pass' : 'take-over' };
      if (me?.role === 'spymaster') return { type: 'clue', word: 'zzz', number: 1 + rng.int(4) };
      // Mostly right.
      const good = cards.flatMap(({ kind, revealed }, i) => (kind === turn && !revealed ? [i] : []));
      const card = rng.int(4) ? (good[rng.int(good.length)] ?? 0) : rng.int(cards.length);
      return { type: 'guess', card };
    },
    secrets({ phase, players, cards, ...rest }, rng) {
      if (phase === 'over' || cards.length === 0) return [];
      const hidden = cards.flatMap(({ revealed }, i) => (revealed ? [] : [i]));
      const a = hidden[rng.int(hidden.length)]!;
      const b = hidden.find((i) => cards[i]!.kind !== cards[a]!.kind)!;
      const kinds = cards.map(({ kind }) => kind);
      [kinds[a], kinds[b]] = [kinds[b]!, kinds[a]!];
      const swapped = cards.map((card, i) => ({ ...card, kind: kinds[i]! }));
      return [
        {
          knownBy: players.filter(({ role }) => role === 'spymaster').map((player) => player.seat),
          state: { ...rest, phase, players, cards: swapped },
        },
      ];
    },
  });
});

describe('setup', () => {
  test('starting needs a team for everyone, and a spymaster and a guesser in each', () => {
    const start = (state: State) => refusal(state, S, { type: 'start' });
    let state = setup();
    expect(start(state)).toBe('Everyone has to choose a team.');
    for (const each of [S, SUN, EXTRA]) state = join(state, each, 'sun');
    state = join(join(state, M, 'moon'), MOON, 'moon');
    expect(start(state)).toBe('Each team needs a spymaster.');
    state = join(join(state, S, 'sun', 'spymaster'), M, 'moon', 'spymaster');
    expect(start(state)).toBeNull();
    expect(start(join(state, MOON, 'sun'))).toBe('Each team needs a guesser.');
  });

  test('a team has one spymaster, who can change their mind', () => {
    let state = join(setup(), S, 'sun', 'spymaster');
    const wish = { type: 'join', team: 'sun', role: 'spymaster' } as const;
    expect(refusal(state, M, wish)).toBe('This team already has a spymaster.');
    expect(refusal(state, S, wish)).toBeNull();
    state = join(state, S, 'moon');
    expect(refusal(state, M, wish)).toBeNull();
  });

  test('someone can take the place of a spymaster who is offline', () => {
    const state = join(status(teams(), S, 'offline'), SUN, 'sun', 'spymaster');
    expect(state.players.map(({ role }) => role)).toEqual([
      'guesser',
      'spymaster',
      'spymaster',
      'guesser',
      'guesser',
    ]);
  });

  test('nothing else can be done before the start, and teams stay after it', () => {
    for (const action of [
      { type: 'clue', word: 'zzz', number: 1 },
      { type: 'guess', card: 0 },
      { type: 'pass' },
      { type: 'take-over' },
    ] as const) {
      expect(refusal(teams(), S, action)).toBe('The match has not started yet.');
    }
    const wish = { type: 'join', team: 'moon', role: 'guesser' } as const;
    expect(refusal(playing(), SUN, wish)).toBe('The teams can no longer be changed.');
    expect(refusal(playing(), SUN, { type: 'start' })).toBe('The match has already started.');
  });

  test('someone offline without a team does not hold up the start and gets one', () => {
    let state = setup(6);
    for (const { seat: each, team, role } of teams().players) state = join(state, each, team!, role);
    expect(refusal(state, S, { type: 'start' })).toBe('Everyone has to choose a team.');
    state = act(status(state, seat(6), 'offline'), S, { type: 'start' });
    expect(state.players[5]).toEqual({ seat: seat(6), team: 'moon', role: 'guesser', online: false });
    expect(state.players.slice(0, 5)).toEqual(teams().players);
  });

  test.each([4, 5, 6, 7, 8, 9, 10])('when the time is up, %i players get fair teams', (count) => {
    for (let round = 0; round < 20; round++) {
      const start = game.onDeadline(ctx(SETUP_MS, `${round}`), setup(count), 'setup-0');
      const sizes = TEAMS.map((team) => start.players.filter((each) => each.team === team).length);
      expect(Math.abs(sizes[0]! - sizes[1]!)).toBeLessThanOrEqual(1);
      expect(startProblem(start.players)).toBeNull();
      expect(start.players.filter(({ role }) => role === 'spymaster')).toHaveLength(2);
      expect(start.phase).toBe('clue');
    }
  });

  test('when the time is up, choices are kept if the match can start with them', () => {
    let state = setup();
    // All in one team, and the spymaster stays there.
    for (const { seat: each } of state.players) state = join(state, each, 'moon');
    state = expire(join(state, M, 'moon', 'spymaster'));
    expect(startProblem(state.players)).toBeNull();
    expect(state.players[1]).toMatchObject({ team: 'moon', role: 'spymaster' });
    expect(state.players.filter(({ team }) => team === 'moon')).toHaveLength(3);
  });

  test('when the time is up, a player who is online becomes the spymaster', () => {
    const offline = [M, MOON].reduce((state, each) => status(state, each, 'offline'), teams());
    const nobody = { ...offline, players: offline.players.map((p) => ({ ...p, role: 'guesser' as const })) };
    const online = status(nobody, MOON, 'online');
    for (let round = 0; round < 10; round++) {
      const { players } = game.onDeadline(ctx(0, `${round}`), online, '');
      expect(players[3]!.role).toBe('spymaster');
    }
    expect(startProblem(expire(nobody).players)).toBeNull();
  });

  test('ends without a winner when too few players are left', () => {
    let state = status(teams(), EXTRA, 'left');
    expect(game.outcome(state)).toBeNull();
    state = status(state, SUN, 'left');
    expect(game.outcome(state)).toEqual({ winners: [] });
    expect(game.viewFor(state, S)).toMatchObject({ phase: 'over', end: 'too-few', winner: null });
  });
});

test('the key has 9 agents for the team that begins, 8 for the other, 7 neutral, 1 assassin', () => {
  const beginners = new Set<Team>();
  for (let round = 0; round < 20; round++) {
    const result = game.applyAction(ctx(0, `${round}`), teams(), S, { type: 'start' });
    if (!result.ok) throw new Error(result.reason);
    const { cards, turn, phase } = result.state;
    const count = (kind: Kind) => cards.filter((card) => card.kind === kind).length;
    expect(phase).toBe('clue');
    expect(new Set(cards.map(({ word }) => word)).size).toBe(25);
    expect([count(turn), count(otherTeam(turn)), count('neutral'), count('assassin')]).toEqual([9, 8, 7, 1]);
    beginners.add(turn);
  }
  expect(beginners.size).toBe(2);
});

describe('clues', () => {
  const give = (word: string) => ({ type: 'clue', word, number: 2 }) as const;

  test('only from the spymaster whose turn it is, once', () => {
    expect(refusal(playing(), M, give('zzz'))).toBe("It is the other team's turn.");
    expect(refusal(playing(), SUN, give('zzz'))).toBe('Only the spymaster gives clues.');
    expect(refusal(guessing(), S, give('zzz'))).toBe('Your team already has a clue.');
    expect(refusal(playing(), SUN, { type: 'guess', card: 0 })).toBe('Wait for the clue.');
  });

  test('cannot contain a hidden word or be a part of one', () => {
    const state = playing();
    state.cards[0]!.word = 'boat';
    for (const word of ['boat', 'BOAT', 'boats', 'Bo-at', "house'boat", 'oat']) {
      expect(refusal(state, S, give(word))).toBe('A clue cannot contain a hidden word, or be a part of one.');
    }
    expect(refusal(reveal(state, 0), S, give('boats'))).toBeNull();
  });

  test.each(['Ship', 'well-known', "o'clock", 'o’clock', 'x'.repeat(20)])('%s is a clue', (word) => {
    expect(game.actionSchema.safeParse(give(word)).success).toBe(true);
  });

  test.each([
    '',
    ' ',
    'two words',
    'x'.repeat(21),
    '-dash',
    'dash-',
    'a--b',
    '7',
    '<b>x</b>',
    '\u{202e}abc',
    'a\u{200b}b',
    'c\u{430}t',
    'line\n',
    '${x}',
    '__proto__',
  ])('%j is not a clue', (word) => {
    expect(game.actionSchema.safeParse(give(word)).success).toBe(false);
  });

  test('a very long word is refused at once', () => {
    const start = performance.now();
    expect(game.actionSchema.safeParse(give('a-'.repeat(100_000) + '!')).success).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test('the pattern also works in an input field, which uses the v flag', () => {
    expect(new RegExp(`^(?:${CLUE_PATTERN})$`, 'v').test('well-known')).toBe(true);
  });
});

test.each([
  null,
  {},
  { type: 'clue', word: 'zzz', number: 0 },
  { type: 'clue', word: 'zzz', number: 10 },
  { type: 'clue', word: ['zzz'], number: 1 },
  { type: 'guess', card: 25 },
  { type: 'guess', card: -1 },
  { type: 'guess', card: 1.5 },
  { type: 'guess', card: 1, seat: 'seat-2' },
  { type: 'join', team: '__proto__', role: 'guesser' },
  { type: 'join', team: 'sun', role: 'admin' },
  JSON.parse('{"type":"pass","__proto__":{"team":"sun"}}'),
])('the schema refuses %j', (action) => {
  expect(game.actionSchema.safeParse(action).success).toBe(false);
});

describe('guesses', () => {
  test('one more than the number of the clue', () => {
    let state = guessing();
    expect(game.viewFor(state, SUN)).toMatchObject({ turn: 'sun', guessesLeft: 3 });
    state = guess(state, SUN, 0);
    state = guess(state, EXTRA, 1);
    expect(game.viewFor(state, SUN)).toMatchObject({ turn: 'sun', guessesLeft: 1 });
    state = guess(state, SUN, 2);
    expect(game.viewFor(state, SUN)).toMatchObject({
      phase: 'clue',
      turn: 'moon',
      guessesLeft: 0,
      remaining: { sun: 6, moon: 8 },
      clues: [{ team: 'sun', word: 'zzz', number: 2, guesses: [0, 1, 2] }],
    });
  });

  test('the time for them starts with the clue and not again', () => {
    const state = act(playing(), S, { type: 'clue', word: 'zzz', number: 2 }, 1000);
    expect(game.deadline(state)).toEqual({ id: 'guess-2', at: 1000 + TURN_MS });
    const next = act(state, SUN, { type: 'guess', card: 0 }, 5000);
    expect(game.deadline(next)).toEqual(game.deadline(state));
  });

  test('passing works after the first guess', () => {
    const pass = { type: 'pass' } as const;
    expect(refusal(guessing(), SUN, pass)).toBe('Make at least one guess first.');
    const state = act(guess(guessing(), SUN, 0), SUN, pass);
    expect(state).toMatchObject({ phase: 'clue', turn: 'moon' });
  });

  test('not by a spymaster, the other team, a spectator, or on a revealed card', () => {
    const attempt = { type: 'guess', card: 0 } as const;
    expect(refusal(guessing(), S, attempt)).toBe('The spymaster cannot guess.');
    expect(refusal(guessing(), MOON, attempt)).toBe("It is the other team's turn.");
    expect(refusal(guessing(), seat(9), attempt)).toBe('You cannot do that now.');
    expect(refusal(guess(guessing(), SUN, 0), SUN, attempt)).toBe('That card is already revealed.');
  });

  test.each([
    ['a neutral card', NEUTRAL_CARD, 8],
    ['an agent of the other team', MOON_CARD, 7],
  ])('%s ends the turn', (_, card, moon) => {
    const state = guess(guessing(), SUN, card);
    expect(game.outcome(state)).toBeNull();
    expect(game.viewFor(state, SUN)).toMatchObject({
      phase: 'clue',
      turn: 'moon',
      remaining: { sun: 9, moon },
    });
  });
});

describe('the end', () => {
  test('the assassin loses the match', () => {
    const state = guess(guessing(), SUN, ASSASSIN_CARD);
    expect(game.outcome(state)).toEqual({ winners: [M, MOON] });
    expect(state.end).toBe('assassin');
    expect(game.deadline(state)).toBeNull();
    expect(refusal(state, SUN, { type: 'guess', card: 0 })).toBe('You cannot do that now.');
  });

  test('finding the last agent wins, also on the last guess', () => {
    const state = reveal(guessing(), 0, 1, 2, 3, 4, 5);
    expect(game.outcome(guess(state, SUN, 6, 7))).toBeNull();
    const won = guess(state, SUN, 6, 7, 8);
    expect(game.outcome(won)).toEqual({ winners: [S, SUN, EXTRA] });
    expect(won.end).toBe('agents');
  });

  test('finding the last agent of the other team makes them win', () => {
    const state = guess(reveal(guessing(), 9, 10, 11, 12, 13, 14, 15), SUN, 16);
    expect(game.outcome(state)).toEqual({ winners: [M, MOON] });
    expect(state.end).toBe('agents');
  });
});

describe('time', () => {
  test('without a clue or a guess the turn is missed, and a guess starts the count again', () => {
    let state = expire(playing(), TURN_MS);
    expect(state).toMatchObject({ phase: 'clue', turn: 'moon', missed: { sun: 1, moon: 0 } });
    expect(game.deadline(state)).toEqual({ id: 'clue-2', at: 2 * TURN_MS });
    state = expire(clue(expire(state), S));
    expect(state.missed).toEqual({ sun: 2, moon: 1 });
    state = guess(clue(expire(state), S), SUN, 0);
    expect(state.missed).toEqual({ sun: 0, moon: 2 });
    // The time is up after a guess: nothing is missed.
    expect(expire(state)).toMatchObject({ phase: 'clue', turn: 'moon', missed: { sun: 0, moon: 2 } });
  });

  test('a turn without a clue is not missed while the spymaster is offline', () => {
    const state = expire(status(playing(), S, 'offline'));
    expect(state).toMatchObject({ phase: 'clue', turn: 'moon', missed: { sun: 0, moon: 0 } });
    // A clue that nobody uses still counts.
    expect(expire(status(guessing(), S, 'offline')).missed.sun).toBe(1);
  });

  test('a match that everyone forgot ends', () => {
    let state = setup();
    for (let i = 0; i < 2 * MAX_MISSED_TURNS && !game.outcome(state); i++) state = expire(state);
    expect(state.end).toBe('too-slow');
    expect(state.winner).toBe(otherTeam(state.turn));
  });
});

describe('leaving', () => {
  test('a teammate can take over from a spymaster who left, with the full time', () => {
    const takeOver = { type: 'take-over' } as const;
    expect(refusal(playing(), SUN, takeOver)).toBe('Your team has a spymaster.');
    expect(refusal(status(playing(), S, 'offline'), SUN, takeOver)).toBe('Your team has a spymaster.');

    let state = status(playing(), S, 'left');
    expect(game.outcome(state)).toBeNull();
    expect(refusal(state, MOON, takeOver)).toBe('Your team has a spymaster.');
    expect(game.viewFor(state, SUN).cards[0]!.kind).toBeNull();
    state = act(state, SUN, takeOver, 5000);
    expect(game.viewFor(state, SUN).cards[0]!.kind).toBe('sun');
    expect(game.viewFor(state, EXTRA).cards[0]!.kind).toBeNull();
    expect(game.deadline(state)).toEqual({ id: 'clue-2', at: 5000 + TURN_MS });
    expect(refusal(state, EXTRA, takeOver)).toBe('Your team has a spymaster.');
    expect(clue(state, SUN).phase).toBe('guess');
  });

  test('taking over during the guesses does not change the time', () => {
    // Also while the other team has its turn.
    const spare = { seat: seat(6), team: 'moon', role: 'guesser', online: true } as const;
    const six = { ...playing(), players: [...playing().players, spare] };
    const waiting = status(six, M, 'left');
    const taken = act(waiting, MOON, { type: 'take-over' }, 5000);
    expect(game.deadline(taken)).toEqual(game.deadline(waiting));

    const state = status(guessing(), S, 'left');
    const next = act(state, SUN, { type: 'take-over' }, 5000);
    expect(game.deadline(next)).toEqual(game.deadline(state));
    expect(refusal(next, SUN, { type: 'guess', card: 0 })).toBe('The spymaster cannot guess.');
    expect(guess(next, EXTRA, 0).phase).toBe('guess');
  });

  test.each([M, MOON])('a team with one player left loses (%s)', (leaver) => {
    const state = status(playing(), leaver, 'left');
    expect(game.outcome(state)).toEqual({ winners: [S, SUN, EXTRA] });
    expect(state.end).toBe('left');
  });

  test('who left does not win', () => {
    const state = guess(clue(status(playing(), EXTRA, 'left'), S), SUN, ASSASSIN_CARD);
    expect(game.outcome(state)).toEqual({ winners: [M, MOON] });
    const won = guess(reveal(clue(status(playing(), EXTRA, 'left'), S), 0, 1, 2, 3, 4, 5, 6, 7), SUN, 8);
    expect(game.outcome(won)).toEqual({ winners: [S, SUN] });
    // Leaving after the match changes nothing.
    expect(game.outcome(status(won, SUN, 'left'))).toEqual({ winners: [S, SUN] });
  });
});

test('only spymasters see the key until the match is over', () => {
  const kinds = (state: State, viewer: SeatId | 'spectator') =>
    game.viewFor(state, viewer).cards.map(({ kind }) => kind);
  const state = guess(guessing(), SUN, 0);
  const key = state.cards.map(({ kind }) => kind);
  for (const viewer of [S, M]) expect(kinds(state, viewer)).toEqual(key);
  for (const viewer of [SUN, MOON, EXTRA, 'spectator'] as const) {
    expect(kinds(state, viewer)).toEqual(['sun', ...Array<null>(24).fill(null)]);
  }
  const over = guess(state, SUN, ASSASSIN_CARD);
  for (const viewer of [SUN, 'spectator'] as const) expect(kinds(over, viewer)).toEqual(key);
});

test('bots play matches to the end, and are never refused', () => {
  checkBots(game);
});
