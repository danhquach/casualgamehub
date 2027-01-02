# Casual Game Hub

A browser hub for playing games with friends. Each game is a separate module.

**Play now:** https://danhquach.github.io/casualgamehub/

It is free, runs in the browser on phones and computers, and needs no account. If nobody has played for a while, the server needs about a minute to wake up.

| Sea Battle | Word Spies | Poker | Match-3 Battle |
|---|---|---|---|
| ![Two boards with hits and misses](docs/images/sea-battle.png) | ![The spymaster's view of 25 words](docs/images/word-spies.png) | ![A poker table after the flop](docs/images/poker.png) | ![Two boards of gems with health bars](docs/images/match3-battle.png) |

## How to play

1. Choose a game, then **Create a room**, or join one of the open rooms. You can also send the link or the six-character code to your friends.
2. The host chooses the settings, and starts. Everyone else can play or only watch.
3. After a match, the host starts a rematch or changes the game.

Nobody there yet? The host can add bots to the room and try any game alone.

Everyone can see and join the open rooms of a game. To play only with people you know, give the room a password, when you create it or later.

If you lose the connection or reload the page, you have 10 minutes to come back to your place. The match goes on meanwhile, so you may miss turns.

| Game | Players | Goal |
|---|---|---|
| **Sea Battle** | 2 | Place five ships, then take turns to shoot at the other fleet. Whoever sinks all ships first wins. In the mode **Salvo**, each ship afloat gives a shot, and in **Streak**, every hit gives another one. |
| **Word Spies** | 4 to 10 | Two teams look for their agents behind 25 words. The spymaster gives one word and a number as a clue, and the team guesses. The first team to find all its agents wins. Who finds the assassin loses. |
| **Poker** | 2 to 8 | No-limit hold'em. Play chips only, with no cash value. The last one with chips wins. |
| **Match-3 Battle** | 2 | When both are ready, swap gems to make lines, both at the same time. Each colour charges its own skill: fire, metal and ice attack, earth defends and wood heals. Bring the other player's health to zero, or have more when the time is up. |

## More

- [Architecture](docs/ARCHITECTURE.md)
- [Tickets](docs/TICKETS.md)
- [Art](docs/ART.md): where the pictures are from

## Setup

Needs Node 22.13 or later in the 22 line (see `.nvmrc`) and pnpm 10 (`corepack enable` installs the pinned version).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173. The game server runs on port 3001.

The server reads these environment variables:

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | Port to listen on | `3001` |
| `ALLOWED_ORIGINS` | Sites that may connect, separated by commas, such as `https://example.com` | `http://localhost:5173,http://localhost:4173` |
| `CLIENT_IP_HEADER` | Header in which the hosting proxy puts the player's address. Only set it behind a proxy that replaces what the client sent | not set: the address of the connection |
| `ADDRESS_LIMITS` | `off` turns off the limits per address, for browser tests | `on` |

Never set `DEBUG` on a live server: Socket.IO would then log every message, including players' secret tokens.

## Scripts

Run from the repo root.

| Script | What it does |
|---|---|
| `pnpm dev` | Starts the server and web client with live reload |
| `pnpm build` | Builds both apps into `apps/*/dist` |
| `pnpm lint` | Runs ESLint on every package |
| `pnpm typecheck` | Type-checks every package |
| `pnpm test` | Runs all unit tests |
| `pnpm --filter @hub/e2e live` | Runs the browser test for the live site at `LIVE_URL` |
| `pnpm e2e` | Builds both apps and runs the browser tests (stop `pnpm dev` first) |

### Browser tests

Install the browsers once with `pnpm --filter @hub/e2e exec playwright install`. The tests run in Chromium, Firefox and WebKit, the engine of Safari. `pnpm e2e --project chromium` runs them in one.

Import `test` from `e2e/players.ts` and call `openPlayers(n)` to get `n` separate players:

```ts
test('two players', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
});
```

When a test fails, its trace and screenshots are in `e2e/test-results`. In CI, download the `e2e-failures-…` artifact of the browser from the run.

## Deployment

Every merge to `main` goes live once all checks pass: first the server on Render, then the client on GitHub Pages, then a browser test creates and joins a room on the live site. The client and server carry the commit they were built from. A page that does not match the server asks the player to refresh.

A server deploy ends all open rooms, so it waits until no match is running, 30 minutes at most. The site stays online meanwhile. A match that starts after the wait, while Render builds the new server, is still cut off: the free plan stops the old server about 10 seconds after the new one starts, without a warning to the players. The server can warn them and let them finish (`SHUTDOWN_SECONDS` in `render.yaml`), but that needs a host that gives it the time. The free plan also stops the server after 15 minutes without players; the first visitor then waits about a minute.

### Set up once

1. On GitHub, under Settings → Pages, choose **GitHub Actions** as the source.
2. On [Render](https://dashboard.render.com), choose New → Blueprint and select this repository. Render reads `render.yaml`.
3. Copy the service's address (`https://….onrender.com`, without a slash at the end) into the GitHub repository variable `SERVER_URL`.
4. Copy the service's deploy hook (Settings → Deploy Hook) into the GitHub repository secret `RENDER_DEPLOY_HOOK`. Whoever has it can start deploys.
5. Run all jobs of the latest CI run on `main` again.

### See how it is doing

- **Numbers:** `/metrics` on the server shows open connections, rooms, players in rooms, running matches, memory and the errors since the last start. Everyone can see them, so there are no names or codes in it.
- **Log:** on Render, under Logs. Every line the server writes is JSON with an `event`, and the room and match it is about. The errors are:

| `event` | Meaning |
|---|---|
| `match failed` | A game threw an exception, which ended the match |
| `bot failed`, `bot refused` | A bot made a mistake. The match goes on |
| `message failed` | The server could not handle a message |
| `server crashed` | An exception ended the server. Render starts it again |
| `client error` | Something failed in a player's page. The text comes from their browser, so anyone can make it up |

### Roll back

1. Open the CI run of the last good commit on `main` (Actions → CI) and choose **Re-run all jobs**. This deploys that commit's server and client together. GitHub allows it for 30 days after the run. Runs from before the deployment was added (#46) have no deploy jobs and cannot be used. A rollback does not wait for running matches, but it does wait for a CI run on `main` that is still in progress, so cancel that one first.
2. Check that the job **Check the live site** passes.
3. Revert the bad commit with a pull request. Otherwise the next merge brings it back.

Do not use Render's own rollback button: it changes only the server, and players would be asked to refresh without end.

## Layout

| Folder | Contents |
|---|---|
| `apps/server` | Game server |
| `apps/web` | Web client |
| `packages/protocol` | Message schemas, types and constants shared by server and client |
| `packages/game-sdk` | The contract between the hub and a game |
| `packages/game-testkit` | Checks that a game keeps to the contract |
| `games/registry` | The only place that lists games |
| `games/sea-battle` | Find the hidden fleet, for two players |
| `games/word-spies` | Two teams with word clues, for 4 to 10 players |
| `games/poker` | No-limit hold'em with play chips, for 2 to 8 players |
| `games/match3-battle` | Lines of gems against each other, in real time, for two players |
| `games/template` | A small game to copy, not shown to players. See [Adding a game](docs/ADDING_A_GAME.md) |
| `e2e` | Browser tests with several players |
| `tools/eslint` | The lint rule that keeps modules separate |

`packages/*` and `games/*` are used directly as TypeScript source, so they have no build step.

## Merging to main

`main` is protected by the `protect-main` ruleset, with no exceptions:

- Changes land through a pull request, by squash or merge commit.
- The **Lint, test, build** check passes and the branch is up to date with `main`.
- Review conversations are resolved.
- No force-pushes, and `main` can't be deleted.

Only admins can create or change `v*` release tags.
