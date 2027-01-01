# game-sdk

The contract between the hub and a game. A game implements it and knows nothing else about the hub. [Adding a game](../../docs/ADDING_A_GAME.md) shows how, step by step.

| Import | What |
|---|---|
| `@hub/game-sdk` | All types, and helpers for settings |
| `@hub/game-sdk/ui` | Parts for screens: `TimeLeft`, a countdown, and `useAct`, to send actions |
| `@hub/game-sdk/rng` | `strongRng()` for real matches and `seededRng(seed)` for tests. Node only |
| `@hub/game-sdk/fixtures/counter` and `…/CounterClient` | A minimal game for tests, and an example to read: [`counter.ts`](src/fixtures/counter.ts), [`CounterClient.tsx`](src/fixtures/CounterClient.tsx) |

## The parts of a game

| Export of the game | Type | Runs on |
|---|---|---|
| `./manifest`: `manifest` | `GameManifest`: name, number of players, settings | both |
| `./server`: `game` | `GameModule`: the rules | server |
| `./client`: default export | `GameClient`: the screen, a React component | browser |

## How a match runs

1. The host picks the game and its settings. The hub makes the form from `manifest.settings`, and `setup` gets the chosen values.
2. A client sends an action. The hub checks it with `actionSchema`, then calls `applyAction`, which gives the new state or a reason to refuse.
3. After every change, each player and spectator gets their own `viewFor`.
4. The hub waits for `deadline` and then calls `onDeadline`. A deadline with another `id` replaces it, so a new time needs a new `id`.
5. The hub reports players who go offline, come back or leave to `onSeatStatus`.
6. The match is over once `outcome` is not null.
7. After every change, the hub asks `bot` for each seat that a bot has. When `waitMs` has passed, it asks again, as the view may have changed, and carries out that action. An action of another `type` than before first waits for its own `waitMs`.

## Rules

- **State is plain JSON:** no `undefined`, dates, maps, sets or classes.
- **Functions are pure.** They never change the state they get, and use no sockets, timers, `Date.now()` or `Math.random()`. Time and chance come from `ctx`.
- **A refused action changes nothing** and does not use `ctx.rng`.
- **Secrets are removed in `viewFor`,** never hidden by the screen. A `reason` must not give one away either.
- **Never wait for a player without a deadline.** They may be offline for 10 minutes before they count as having left.
- **Expect anything in `applyAction`:** the schema only checks the shape. Whose turn it is and what is allowed is up to the game.
- **A match must end** when too few players are left.
- An exception ends the match for everyone, with an error.
