# Casual Game Hub: architecture plan

Status: approved

## 1. Goal

A browser hub where friends open a link, get a random name they can change, and play games together. Every game is a separate module; adding one must not require changing hub code.

**In v1:** guest identity, private rooms by link/code, spectators, reconnect, four games.
**Not in v1:** accounts, public matchmaking, voice/video, native apps, real-money play, horizontal scaling.

## 2. Decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| D1 | TypeScript monorepo (pnpm workspaces) | One language and shared types across client, server and games | Separate repos: versioning overhead with no benefit at this size |
| D2 | Server-authoritative; clients send intents only | Three of the four games have secrets; no client can be trusted with them | Peer-to-peer |
| D3 | Node + Socket.IO, with our own thin game contract | Transport reconnect and rooms come built in; the contract stays ours | boardgame.io (turn-based model fits match-3 poorly); Colyseus (its room/schema model would leak into every game) |
| D4 | React + Vite client, each game UI lazy-loaded | Game bundles stay independent | Next.js: no need for SSR |
| D5 | Room state in memory, single server process | Simplest thing that works for friend groups | Redis/Postgres now. **Cost: a deploy or crash ends live games** |
| D6 | Send the full per-player view on every change | Views are a few KB; no diff bugs | Delta sync |
| D7 | Modules are built in at compile time | Type-safe, simple to test | Runtime plugins: would need sandboxing |
| D8 | Web client on GitHub Pages; game server on Render's free plan | Pages is free and already with the repo, but serves static files only and cannot run the server. Render runs a standard Node server. **Cost: it sleeps after 15 minutes without traffic, which clears open rooms, and takes about a minute to wake** | Pages alone with one player's browser acting as server: that player could read all secrets, and closing their tab ends the game |

## 3. Layout

```
apps/
  server/         HTTP + sockets, identity, rooms, match runner
  web/            hub UI: home, page of a game, room lobby, game frame
packages/
  protocol/       message schemas (zod) shared by client and server
  game-sdk/       GameModule contract, types, RNG interface
  game-testkit/   contract tests every game must pass
games/
  sea-battle/     each exports ./manifest, ./server, ./client
  word-spies/
  poker/
  match3-battle/
  template/       to copy for a new game; not in the registry
  registry/       the ONLY place that lists games
e2e/              Playwright, multiple browser contexts
```

Dependency rules, enforced by lint in CI:
- `games/*` may import only `game-sdk` (and `game-testkit` in tests); never another game or an app.
- `apps/*` reach games only through `games/registry`.
- Only a game's server code may import its server code, so neither `./client` nor files it shares with the server can pull it in. This includes `import type`: put shared types in a shared file. Outside the game, only `games/registry/src/server.ts` and `apps/server` may reach it.
- `games/registry` may import games and `game-sdk`; `packages/*` never import games or apps.

Inside a game, server code lives in `src/server/` (or `src/server.ts`) and client code in `src/client/`. The lint rule is `tools/eslint/module-boundaries.js`.

## 4. Game module contract

```ts
interface GameModule<State, Action, View, Config> {
  manifest: { id: string; name: string; minPlayers: number; maxPlayers: number;
              settings: Record<string, Setting> };
  actionSchema: ZodType<Action>;

  setup(ctx: Ctx, seats: SeatId[], config: Config): State;
  applyAction(ctx: Ctx, s: State, seat: SeatId, a: Action): Result<State>;
  onSeatStatus(ctx: Ctx, s: State, seat: SeatId, st: 'online' | 'offline' | 'left'): State;

  deadline(s: State): { id: string; at: number } | null;
  onDeadline(ctx: Ctx, s: State, id: string): State;

  viewFor(s: State, viewer: SeatId | 'spectator'): View;
  outcome(s: State): Outcome | null;

  bot(ctx: Ctx, v: View, seat: SeatId, bots: SeatId[]): { action: Action; waitMs: number } | null;
}
interface Ctx { now: number; rng: Rng }

// ./client default export
type GameClient = React.ComponentType<{
  view: View; mySeat: SeatId | null;
  seats: SeatInfo[];                    // live name, colour, avatar, status
  active: boolean;                      // false while disconnected or once the match is over
  send(a: Action): Promise<{ ok: true } | { ok: false; reason: string }>;
  now(): number;                        // the server's clock, for countdowns
}>;
```

The exact types and all rules are in `packages/game-sdk` and its README. [ADDING_A_GAME.md](ADDING_A_GAME.md) is the guide.

Rules:
- State is plain JSON. Logic is pure: no sockets, timers, `Date.now()` or `Math.random()`. The same inputs always replay to the same result.
- `viewFor` is the **only** way data leaves the server. Secrets are removed there, never hidden in the UI.
- `rng` is a cryptographically strong stream, seeded by the server per match. The seed is never sent or logged while a match is live.
- Settings are choices from lists, declared in the manifest. The hub makes the form from them and checks the values.
- Games know seat ids only. The hub supplies names, so renaming mid-game works everywhere for free.
- Animation data (e.g. match-3 cascades) is part of the view and filtered the same way.
- Teams and roles are handled by the game's own first phase, not by the hub.

What building Sea Battle showed (#19):

| Pain point | Result |
|---|---|
| A free-form settings schema gave the hub nothing to build a form from | Settings are lists of choices in the manifest |
| A third player in the room blocked a game for two | Players can choose to only watch |
| Screens could not import styles | `game-sdk` declares them |
| Every screen needs a countdown, has to show whose turn it is, and refusals that can come after the turn is over | `TimeLeft`, `TurnSign` and `useAct` in `@hub/game-sdk/ui` |
| A turn that times out leaves no trace, so players lost without a warning | Up to each game: Sea Battle has the number of missed turns in its view. The guide says so |
| Tests could not tell a missing secret from no secret | The testkit asks for `secrets` in every state, or `null` for a game without any |
| The contract test of Sea Battle played long matches and was too slow for CI | It aims better now, the time limit is higher, and the testkit README says how |
| A game is listed in three files, because the browser must not load rules and the server must not load screens | Kept. A test checks that the lists match |
| One deadline at a time | Kept. A game with several clocks gives the next one. Match-3 Battle, in real time, also needs only one: the waiting time of a player is checked when they swap |
| The hub knows winners but no scores | Kept. A game shows its own scores in its view, also after the match |

## 5. Identity

- On first visit the server issues a public `playerId`, a secret 128-bit session token (kept in localStorage) and a random name such as "Brave Otter".
- Rename any time, including mid-game; everyone sees it at once.
- Names: 2-20 characters after trimming, control/invisible characters stripped, always rendered as text. A duplicate in a room gets a suffix ("Sam 2"), also when it only differs in case or by common look-alike letters. The suffix belongs to the room; the player's own name stays as typed.
- Each player also gets a colour and an animal, so they can be told apart at a glance. In a room, everyone is another animal: who joins later gets a free one if theirs is taken, and keeps it in that room. A random name changes with the animal; a name that the player typed does not.
- The browser sends its token in the first message, `hello`. An unknown one gets a new identity.
- Identities are in memory only, so a server restart or sleep gives everyone a new one. Past 10,000 offline players, the one offline longest is forgotten.
- Only `playerId` is ever shown to others. The same token in two tabs is one player; the newest tab takes over.

## 6. Rooms and matches

```
LOBBY --host starts--> PLAYING --outcome--> RESULTS --rematch / change game--> LOBBY
```

- Every game has a page, `#/g/<id>`, where players make a room for it or join one of its open rooms. A room moves to the list of another game when the host chooses that.
- The list shows rooms with someone online and a free place: code, name of the host, number of players online, whether a match is played and whether there is a password. Nothing else about a room is public. The ones that wait for players come first, then the newest, 50 at most, and 10 at most with hosts from one network (IPv4 address or IPv6 /48).
- Whoever is on the page of a game gets a new list when it changes, once a second at most.
- Room code: 6 characters, no look-alikes; share link `#/r/<CODE>` (hash route, because Pages has no server-side routing). Creating and joining share one rate limit. Asking for a list has its own.
- The host can give the room a password, when making it or later, and change or remove it. Everyone who has no place in the room has to type it, also with the link or the code. Who is in the room stays, and comes back without it after losing the connection, but not after leaving. The server keeps only a salted hash (scrypt) in memory, and never sends or logs the password.
- The host picks the game and settings, starts, and can kick. If the host leaves or is offline for 60 s, the longest-present online player becomes host and stays host. A kicked player cannot join that room again.
- Everyone online when a match starts gets a seat, except players who chose to only watch. With more players than the game allows, the match does not start until enough of them watch. Joining during a match means spectating until the next one.
- A player who leaves during a match loses their seat; the match keeps their name.
- The host can add bots between matches, up to the most players the game allows, and remove them. A bot is called "Bot Otter", so every game shows what it is. It gets only the view of its seat, and the hub carries out its actions like those of a player. Bots are never host, do not count in the list of open rooms, make room when people join, and stop while nobody is online.
- Players stay in the room between games.
- On disconnect a player shows as offline and keeps their place, name and seat for 10 minutes. Then they count as having left.
- During a match, the game's own deadlines decide what happens (e.g. poker checks or folds). Reconnecting restores the current view.
- A room holds up to 16 players: the largest game plus spectators.
- A player is in one room at a time.
- Every change sends the whole room (code and players) to everyone in it.
- A room is deleted once nobody has been online in it for 10 minutes.
- While the connection is down, the page shows "Reconnecting" and disables every action.

## 7. Message flow

```
client -> action {matchId, actionId, payload}
server: check token and seat -> dedupe actionId -> validate schema
        -> applyAction -> version++ -> viewFor() per viewer
client <- ack {ok | error}
client <- view {matchId, version, now, view} (older versions ignored)
```

Every message is a zod schema in `packages/protocol`. A rejected one gets a typed error (such as `invalid_message`, `rate_limited` or `room_full`) and the connection stays open. A connection is closed for a message over 16 KB, binary data or a flood of packets. Sockets are WebSocket only, and only from the origins in `ALLOWED_ORIGINS`.

Limits per IP address hold across connections: 40 open at once, one new connection every 5 seconds after the first 100, one room created or joined per second after the first 60, and one password set or tried every 30 seconds after the first 20. All players together can have 500 connections. For IPv6, an address is the /64 network, and the /48 around it gets three times these limits. A room keeps at most 8 places for offline players from one network (IPv4 address or IPv6 /48); past that, the one offline longest is given up.

The page has a content security policy: it loads only its own files and connects only to the game server. Inline styles written in HTML are blocked, too; styles that React sets still work.

The server first sends its version, the commit it was built from. A page built from another commit stops there and asks the player to refresh.

Actions for one room are processed one at a time. An exception in a game ends that match with an error screen; the room and the server survive.

A deadline goes off once, and not after the game replaced it. A match that everyone left is over.

The server logs the start and end of rooms and matches, and errors, as lines of JSON. Pages send their errors to the server, at most 5 each. The server itself never logs session tokens or what players do in a running match. An error from a page is free text: what looks like a token is taken out of it, and a game must not put anything secret in the text of an error. How to read it all is in the [README](../README.md#see-how-it-is-doing).

## 8. Games

| Game | Players | Secret data | What it proves |
|---|---|---|---|
| Sea Battle (find the hidden fleet) | 2 | Opponent's fleet | The contract, with the simplest rules |
| Word Spies (team word clues) | 4-10 | Key card (spymasters only) | Teams and roles |
| Poker (no-limit hold'em, play chips) | 2-8 | Hole cards, deck | Timers, disconnects, complex rules |
| Match-3 Battle | 2 | None: gems are only drawn when they fall | Real-time play and animation ([rules](MATCH3_BATTLE.md)) |

Poker follows the usual rules of a no-limit hold'em tournament. Where they leave a choice, or do not fit an online table:

- **Button and blinds:** the big blind always moves to the next player still in. The small blind and the button follow, also to the place of someone who is out; then nobody pays the small blind or the button is at an empty place.
- **Blinds double** after the chosen time, from the next hand on, up to all chips on the table.
- **Turns:** when the time is up, a player checks if possible and otherwise folds. Players who are offline, or missed two turns in a row, get 5 seconds instead of the full time.
- **Leaving:** a player who leaves folds and takes the last free place. Their bet stays in the pot, and all their other chips are gone. Someone who is all in wins only as much of the bet as they paid themselves; what then belongs to nobody is gone, too. A player who is online but misses 20 turns in a row counts as one who left.
- **Standings:** of players who go out in the same hand, the one who began it with more chips is better. With the same number of chips, they share the place.
- **Showing cards:** if someone is all in, everyone still in the hand shows. Otherwise the last one to raise on the river, or who is left of the button, shows first, and then only players whose cards are not beaten. A beaten hand that stays hidden is marked as such, and nobody else ever sees it. If everyone else folded, the winner shows nothing.

Naming: this repo is public, so every game uses an original name, art and word list, and no commercial game is named.

## 9. Testing

- **Unit:** rules for each game, replayed with a fixed seed.
- **Contract (testkit), every game:** state survives a JSON round trip; replay is deterministic; illegal actions change nothing; bots finish their matches and are never refused; and **no-leak**: changing only another player's secret must not change my view.
- **Integration:** real sockets for join, rename, reconnect, kick, host change.
- **Security:** attacks on every game over real sockets, and a check of every packet that players and spectators get (`apps/server/src/security.test.ts`). Known vulnerabilities in dependencies are checked for every change and once a week (`audit.yml`).
- **Load:** 50 rooms with 4 players each, and thousands of rooms that come and go (`docs/LOAD_TEST.md`). Run by hand, as a busy CI machine makes the times useless.
- **E2E:** Playwright with 2-4 browser contexts playing a full match of each game, in Chromium, Firefox and WebKit.
- **Phones:** checked before a release, on iOS Safari and Android Chrome: the flows of the hub, one move in every game, and that nothing sticks out at the side. Last done for v1.0 by script, in the iOS 27 simulator and an Android 15 emulator. Typing on the phone's keyboard was not tested on iOS.
- **Accessibility:** axe checks the screens of the hub and the games, in light and dark (`e2e/tests/accessibility.spec.ts`). That finds only part of the problems, so keyboard use and what a screen reader gets have tests of their own.
- CI blocks merge on lint, types, unit, contract and E2E.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Secrets leak to a client | `viewFor` as single exit, plus the no-leak contract test |
| Contract does not fit later games | Built alongside Sea Battle; reviewed before the second game starts |
| Deploy kills live games | Accepted in v1; a deploy waits until no match is running, 30 minutes at most. A match that starts while the new server is built is cut off. State is JSON, so persistence can be added later |
| Match-3 feels laggy | Animate the swap immediately, reconcile with the server; measured in its own ticket |
| Render sleeps when idle | WebSocket messages count as traffic, so active games stay up; the client shows a "waking up the server" screen |
