# game-testkit

Checks that a game keeps to the contract in `packages/game-sdk`. Every game must pass it.

```ts
import { checkGame } from '@hub/game-testkit';

test('keeps to the contract', () => {
  checkGame(game, {
    // Something this player might try: often legal, sometimes refused.
    act: (state, seat, rng) => ({ add: 1 + rng.int(3) }),
    // For every secret, the state with only that secret changed, everywhere it is stored, and who
    // may know it. Also asked after the match: leave out what everyone may see then.
    secrets: (state, rng) =>
      state.seats.map((seat) => ({ knownBy: [seat], state: withOtherCards(state, seat, rng) })),
  });
});
```

It plays random matches with every number of players, every option of every setting, and players who go offline. In every third match, players also leave. It throws if:

- a state, view, deadline or outcome does not survive a trip through JSON (`-0` does not)
- the game changes the state it was given, also for a refused action
- the game uses the global `Date`, `crypto` or `performance`, `Math.random()` or a timer
- the same match gives another result when it is replayed
- a refused action has no reason or uses `ctx.rng`
- changing a secret changes the view of someone who may not know it, spectators included, also by the order of keys
- a deadline stays after it has passed, or moves without a new id
- a match does not end by play
- the default of a setting is not one of its options

`checkBots(game)` plays matches in which every player is a bot. It throws if a bot is refused, uses time or chance that is not from `ctx`, or if a match does not end.

Let `act` play well most of the time, so that matches are short. The whole check should take less than a second on your computer, because CI is slower. For a game with long matches, lower `matches` from its 30.

Each game must take care of the rest itself:

- a secret that `secrets` does not list, or a second copy of it in the state that `secrets` forgets
- a secret that a `reason` gives away
- time or chance from an import, such as `node:crypto`, or from `Intl`. Replaying finds it only if it changes the state
- waiting for a player without a deadline, and a match that goes on with too few players
