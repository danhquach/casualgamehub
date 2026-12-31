# Casual Game Hub

A browser hub for playing games with friends. Each game is a separate module.

- [Architecture](docs/ARCHITECTURE.md)
- [Tickets](docs/TICKETS.md)

## Setup

Needs Node 22.13 or later in the 22 line (see `.nvmrc`) and pnpm 10 (`corepack enable` installs the pinned version).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173. The game server runs on port 3001.

The server reads two environment variables:

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | Port to listen on | `3001` |
| `ALLOWED_ORIGINS` | Sites that may connect, separated by commas, such as `https://example.com` | `http://localhost:5173,http://localhost:4173` |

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
| `pnpm e2e` | Builds both apps and runs the browser tests (stop `pnpm dev` first) |

### Browser tests

Install the browser once with `pnpm --filter @hub/e2e exec playwright install chromium`.

Import `test` from `e2e/players.ts` and call `openPlayers(n)` to get `n` separate players:

```ts
test('two players', async ({ openPlayers }) => {
  const [alice, bob] = await openPlayers(2);
});
```

When a test fails, its trace and screenshots are in `e2e/test-results`. In CI, download the `e2e-failures` artifact from the run.

## Layout

| Folder | Contents |
|---|---|
| `apps/server` | Game server |
| `apps/web` | Web client |
| `packages/protocol` | Message schemas, types and constants shared by server and client |
| `packages/game-sdk` | Types every game uses |
| `games/registry` | The only place that lists games |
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
