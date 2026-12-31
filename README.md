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

## Scripts

Run from the repo root.

| Script | What it does |
|---|---|
| `pnpm dev` | Starts the server and web client with live reload |
| `pnpm build` | Builds both apps into `apps/*/dist` |
| `pnpm lint` | Runs ESLint on every package |
| `pnpm typecheck` | Type-checks every package |
| `pnpm test` | Runs all unit tests |

## Layout

| Folder | Contents |
|---|---|
| `apps/server` | Game server |
| `apps/web` | Web client |
| `packages/protocol` | Types and constants shared by server and client |
| `packages/game-sdk` | Types every game uses |
| `games/registry` | The only place that lists games |

`packages/*` and `games/*` are used directly as TypeScript source, so they have no build step.
