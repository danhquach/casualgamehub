# Tickets

Status: filed as GitHub issues, which are the source of truth from here on. Size: S / M / L (relative).
Definition of done for every ticket: acceptance criteria covered by automated tests where possible, CI green.

| Milestone | Outcome | Tickets |
|---|---|---|
| M0 Foundation | Repo builds, tests and enforces module boundaries in CI. | 4 |
| M1 Hub | Friends open a link, get a random name, rename, and see each other in a deployed room. | 8 |
| M2 Game platform + Sea Battle | The module contract works, proven by a first complete game. | 7 |
| M3 Word Spies | Team game with secret roles, added without hub changes. | 3 |
| M4 Poker | Hold'em with play chips, timers and correct side pots. | 4 |
| M5 Match-3 Battle | Real-time head-to-head game. | 3 |
| M6 v1.0 hardening | Reliable, accessible and documented for release. | 5 |

Order: M0 → M1 → M2. After M2, M3, M4 and M5 are independent and can run in parallel or be reordered. M6 is last.

## M0 Foundation

### #1 Scaffold the pnpm TypeScript monorepo

Size: M | Labels: infra | Depends on: none

Create the workspace layout from ARCHITECTURE section 3.

- [ ] `pnpm install && pnpm dev` starts server and web with one command
- [ ] `build`, `lint`, `typecheck` and `test` scripts run across all packages
- [ ] TypeScript strict mode is on; Node version is pinned
- [ ] README covers setup and scripts

### #2 Add CI pipeline

Size: S | Labels: infra, testing | Depends on: #1

Every PR is checked automatically.

- [ ] GitHub Actions runs install, lint, typecheck, unit tests and build on PRs and main
- [ ] A failing step fails the run
- [ ] Main branch protection requires the check

### #3 Enforce module boundaries with lint

Size: S | Labels: infra, game-sdk | Depends on: #1, #2

Keep games separate by rule, not by habit.

- [ ] A game importing another game or an app fails lint
- [ ] An app importing a game other than via `games/registry` fails lint
- [ ] A game's `./client` importing its `./server` fails lint
- [ ] Each rule is proven by a failing fixture

### #4 Set up the Playwright multi-player E2E harness

Size: M | Labels: testing | Depends on: #2

Drive several players in one test.

- [ ] A helper opens N isolated players in separate browser contexts
- [ ] A smoke test loads the home page as 2 players in CI
- [ ] Trace and screenshot are kept as artifacts on failure only

## M1 Hub

### #5 Socket server and shared protocol package

Size: M | Labels: server | Depends on: #1

Typed, validated messaging between client and server.

- [ ] All messages are defined as zod schemas in `packages/protocol`
- [ ] Invalid messages get a typed error; the server does not crash
- [ ] Per-connection rate limit and maximum payload size are enforced
- [ ] Origins are restricted by configuration; `/healthz` responds

### #6 Guest identity with random names

Size: M | Labels: server, hub | Depends on: #5

Players are recognisable without signing up.

- [ ] First visit issues a playerId, a 128-bit secret token, a random name, a colour and an avatar
- [ ] Reload keeps the same identity
- [ ] The token never appears in messages to other players or in logs
- [ ] An unknown or malformed token gets a fresh identity
- [ ] The same token in two tabs is one player; the newest tab takes over and the older one says so

### #7 Rename player

Size: S | Labels: server, hub | Depends on: #6, #8

Let players choose a name friends know.

- [ ] Rename works in the lobby and during a match; everyone in the room sees it without refresh
- [ ] Names are 2-20 characters after trimming; control and invisible characters are stripped
- [ ] A duplicate name in a room gets a suffix
- [ ] HTML or script in a name shows as plain text
- [ ] The name survives reload

### #8 Create, join and leave rooms

Size: L | Labels: server, hub | Depends on: #6

Private rooms by code or link.

- [ ] Creating a room returns a 6-character code without look-alike characters
- [ ] Joining works by code (any case) and by `#/r/<CODE>`
- [ ] Unknown and full rooms show a clear message
- [ ] Join attempts are rate-limited
- [ ] Everyone sees joins and leaves live
- [ ] Rooms empty for 10 minutes are deleted

### #9 Host controls and host migration

Size: M | Labels: server, hub | Depends on: #8

One person runs the room, and it survives them leaving.

- [ ] The creator is host and is marked in the player list
- [ ] The host can kick; a kicked player cannot rejoin that room with the same identity
- [ ] Host-only actions from others are rejected by the server
- [ ] If the host leaves, or is offline for 60 s, the longest-present online player becomes host

### #10 Reconnect and presence

Size: M | Labels: server, hub | Depends on: #8

A dropped connection should not lose your place.

- [ ] Players show as online or offline
- [ ] Reload or network loss returns the player to the same room and seat
- [ ] The client shows a reconnecting state and disables actions while offline
- [ ] A test covers disconnect and return mid-room

### #11 Home and lobby UI

Size: M | Labels: hub | Depends on: #7, #8, #9, #10

The hub's main screens, usable on a phone.

- [ ] Home: my name with edit, create room, join by code
- [ ] Lobby: player list with avatar, name, host and status; copy-link button
- [ ] Usable at 360 px width and with keyboard only
- [ ] E2E: two players join by link, one renames, the other sees it

### #12 Deploy to a hosted environment

Size: M | Labels: infra | Depends on: #2, #11

Friends can actually open it.

- [ ] The web client is served from GitHub Pages and works under the `/casualgamehub/` base path, including room links and reload
- [ ] The game server runs on Render's free plan over WSS, configured by `render.yaml` in the repo, and accepts only the Pages origin and local development
- [ ] While the server wakes from sleep (about a minute), the client shows a "waking up the server" screen, then connects by itself
- [ ] Merge to main deploys client and server automatically once CI passes; a version mismatch prompts players to refresh
- [ ] A post-deploy smoke test creates and joins a room
- [ ] Rollback steps are documented and tried once

## M2 Game platform + Sea Battle

### #13 Define the GameModule contract

Size: M | Labels: game-sdk | Depends on: #3

The interface every game implements (ARCHITECTURE section 4).

- [ ] Server and client types are exported from `game-sdk`
- [ ] A strong server RNG and a seeded test RNG share one interface
- [ ] A minimal counter game in test fixtures implements it
- [ ] The contract is documented in the package README

### #14 Build the game testkit

Size: M | Labels: game-sdk, testing | Depends on: #13

Contract tests any game can run in a few lines.

- [ ] Checks JSON round trip, deterministic replay and that illegal actions change nothing
- [ ] No-leak check: changing only another seat's secret leaves my view and the spectator view unchanged
- [ ] Each check is shown to fail on a deliberately broken fixture game

### #15 Match runner

Size: L | Labels: server, game-sdk | Depends on: #8, #10, #13

Run any module inside a room.

- [ ] Actions are checked for seat, schema and duplicate actionId, and are processed one at a time per room
- [ ] Each viewer receives only their own versioned `viewFor` output
- [ ] Module deadlines fire once, and not after they have been superseded
- [ ] Seat online, offline and left events reach the module
- [ ] Reconnecting delivers the current view
- [ ] An exception in a module ends that match only

### #16 Game picker, settings, results and rematch

Size: L | Labels: hub | Depends on: #11, #15

The room flow around any game.

- [ ] The host picks from the registry and edits settings; everyone sees the choice
- [ ] Start is blocked with a reason when the player count does not fit
- [ ] Late joiners spectate until the next match
- [ ] The game UI is lazy-loaded and a UI crash shows an error, not a blank page
- [ ] Results offer rematch and change game; the room stays together

### #17 Sea Battle: rules engine

Size: M | Labels: game:sea-battle | Depends on: #14

Server logic for the 2-player fleet game.

- [ ] 10x10 grid; ships 5, 4, 3, 3, 2; manual or random placement
- [ ] Overlapping or out-of-bounds placement, repeat shots and out-of-turn shots are rejected
- [ ] Hit, miss, sunk and win are correct
- [ ] Turn timer (configurable) and a leaving player are handled
- [ ] Opponent ship positions stay hidden until sunk or match end
- [ ] Testkit passes

### #18 Sea Battle: UI and E2E

Size: M | Labels: game:sea-battle, testing | Depends on: #16, #17

Playable on desktop and phone.

- [ ] Place, rotate and randomise ships by mouse, touch and keyboard
- [ ] Turn, last shot and sunk ships are clear without relying on colour alone
- [ ] Spectators see only public information
- [ ] E2E: a full match, including one mid-game reload and one rename

### #19 Review the contract and write the add-a-game guide

Size: S | Labels: game-sdk, documentation | Depends on: #18

Fix the contract before more games depend on it.

- [ ] Pain points from Sea Battle are resolved or recorded
- [ ] `docs/ADDING_A_GAME.md` and a copyable template exist
- [ ] A game made from the template appears in the hub by editing only the registry

## M3 Word Spies

### #20 Word Spies: rules engine

Size: L | Labels: game:word-spies | Depends on: #19

Two teams, spymasters give one-word clues.

- [ ] Setup phase: choose team and role; start needs one spymaster and at least one guesser per team
- [ ] 25 words; key of 9/8 agents, 7 neutral, 1 assassin
- [ ] Clue is a word plus a number; guess limit is number + 1; passing works
- [ ] Wrong guess, assassin and last-agent endings are correct
- [ ] If a spymaster leaves, a teammate can take the role; if a team becomes unplayable the match ends
- [ ] The key reaches spymasters only until the match ends
- [ ] Testkit passes

### #21 Word Spies: word list

Size: S | Labels: game:word-spies | Depends on: #19

An original list we can publish.

- [ ] At least 400 original, family-friendly words, with no duplicates
- [ ] Not copied from any commercial game; source and licence recorded
- [ ] A test checks count, duplicates and length

### #22 Word Spies: UI and E2E

Size: M | Labels: game:word-spies, testing | Depends on: #20, #21

Board, clue entry and team panels.

- [ ] Spymaster and guesser views are clearly different
- [ ] Teams are distinguishable without colour alone
- [ ] The 25-card board is readable at 360 px
- [ ] E2E: a 4-player match to a win, and one ended by the assassin
- [ ] No hub code changed apart from the registry entry

## M4 Poker

### #23 Poker: hand evaluator

Size: M | Labels: game:poker | Depends on: #19

Find the best 5 of 7 cards.

- [ ] All hand ranks, kickers and the ace-low straight are correct
- [ ] Exact ties are detected
- [ ] Category counts across all 2,598,960 five-card hands match the known values

### #24 Poker: betting engine and side pots

Size: L | Labels: game:poker | Depends on: #23

No-limit hold'em, one hand.

- [ ] Blinds and action order are correct, including heads-up
- [ ] Minimum raise is enforced; a short all-in does not reopen betting
- [ ] Side pots, split pots and the odd chip are correct
- [ ] Property test: total chips never change
- [ ] Hole cards and deck stay hidden; folded hands are never revealed; showdown reveals only hands that must show
- [ ] Testkit passes

### #25 Poker: table lifecycle

Size: M | Labels: game:poker | Depends on: #24

Many hands until there is a winner.

- [ ] The dealer button moves correctly, including after a player is knocked out
- [ ] Settings: starting chips, blinds, blind increase and turn time
- [ ] On timeout, check if possible, otherwise fold; offline players do not stall the table
- [ ] A leaving player folds and their chips are removed under a documented rule
- [ ] The match ends with one player left, with final standings shown

### #26 Poker: UI and E2E

Size: L | Labels: game:poker, testing | Depends on: #16, #25

A table for 2-8 players.

- [ ] Shows seats, stacks, bets, pots, dealer button and turn timer
- [ ] Bet control has a slider, exact entry and presets, and cannot submit an illegal amount
- [ ] Usable with 8 players at 360 px
- [ ] Clearly labelled as play chips with no cash value
- [ ] E2E: 3 players, with one side pot and one timeout

## M5 Match-3 Battle

### #27 Match-3 Battle: design spec

Size: S | Labels: game:match3-battle, design | Depends on: #19

Settle the rules of a real-time battle. The owner will supply details when this milestone starts.

- [ ] Defines board size, gem types, damage, combos, attacks and win condition
- [ ] Play is real time: both players act at once, no turns (starting proposal: each on their own 8x8 board, matches damage the opponent)
- [ ] Defines match length and tie handling
- [ ] Approved by the owner before engine work starts

### #28 Match-3 Battle: engine

Size: L | Labels: game:match3-battle | Depends on: #27

Server logic for boards and combat.

- [ ] Swap, match, cascade and refill are correct and always finish
- [ ] Boards start with no matches and at least one legal move; dead boards reshuffle
- [ ] Simultaneous actions are resolved in a fixed, tested order
- [ ] Upcoming gems are never sent to clients
- [ ] Testkit passes

### #29 Match-3 Battle: UI, animation and E2E

Size: L | Labels: game:match3-battle, testing | Depends on: #16, #28

It has to feel responsive.

- [ ] The swap animates immediately and rolls back if rejected
- [ ] Cascades play from server data and end on the exact server board
- [ ] Playable at 150 ms simulated round-trip latency
- [ ] Gems differ by shape as well as colour; reduced-motion is respected
- [ ] E2E: a full match to a win

## M6 v1.0 hardening

### #30 Load and resilience test

Size: M | Labels: testing, infra | Depends on: #12, #22, #26, #29

Know the limits before inviting people.

- [ ] A script simulates 50 rooms with 4 players each; latency and memory results are recorded
- [ ] No memory growth after rooms are created and deleted repeatedly
- [ ] A deploy waits until no match is running, 30 minutes at most; clients show a clear message when a room is gone

### #31 Security pass

Size: M | Labels: server, testing | Depends on: #22, #26, #29

Try to cheat and break it.

- [ ] Checked: token guessing, acting for another seat, replayed actions, malformed payloads, room-code scanning, script injection in names and clues
- [ ] Raw socket traffic for every game contains no secrets
- [ ] Dependency audit runs in CI
- [ ] Findings are fixed or filed

### #32 Accessibility and cross-browser pass

Size: M | Labels: hub, accessibility, testing | Depends on: #22, #26, #29

Works for everyone in the group.

- [ ] Automated accessibility checks pass on the hub and all games
- [ ] Hub flows work by keyboard and screen reader
- [ ] Checked on current Chrome, Firefox and Safari, plus iOS and Android

### #33 Error logging and basic metrics

Size: S | Labels: server, infra | Depends on: #12, #15

Find out when something breaks.

- [ ] Structured logs carry room and match ids, never tokens or live-game secrets
- [ ] Client errors are reported to the server with rate limiting
- [ ] Active rooms, players and error counts are visible

### #34 Release v1.0

Size: S | Labels: documentation | Depends on: #30, #31, #32, #33

Ship it.

- [ ] README has the live link, screenshots and how to play
- [ ] A real playtest with friends has covered all four games; bugs are triaged
- [ ] No open high-severity bugs; `v1.0.0` is tagged with release notes

## Parked (not filed)

Persistence across restarts, chat and emotes, bots, accounts and stats, public matchmaking, joining poker mid-match, localisation.
