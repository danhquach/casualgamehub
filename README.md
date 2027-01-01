# Casual Game Hub

A browser hub for playing games with friends. Each game is a separate module.

**Play:** https://danhquach.github.io/casualgamehub/

- [Architecture](docs/ARCHITECTURE.md)
- [Tickets](docs/TICKETS.md)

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

A server deploy ends all open rooms. Players in a room see a warning with the time left, up to about 5 minutes, and can finish their match on the old server, as long as they do not reload the page or lose the connection. The time is `SHUTDOWN_SECONDS` in `render.yaml`. The free plan also stops the server after 15 minutes without players; the first visitor then waits about a minute.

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
| `message failed` | The server could not handle a message |
| `server crashed` | An exception ended the server. Render starts it again |
| `client error` | Something failed in a player's page. The text comes from their browser, so anyone can make it up |

### Roll back

1. Open the CI run of the last good commit on `main` (Actions → CI) and choose **Re-run all jobs**. This deploys that commit's server and client together. GitHub allows it for 30 days after the run. Runs from before the deployment was added (#46) have no deploy jobs and cannot be used.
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
