# Adding a game

A game is a folder in `games/`. The hub finds it through `games/registry`; nothing else in the hub changes. Read the [contract](../packages/game-sdk/README.md) first: it has the parts of a game, how a match runs, and the rules.

## 1. Copy the template

`games/template` is a small working game, "Secret Number". It is tested with everything else but not in the registry, so players do not see it.

```sh
cp -R games/template games/my-game
rm -rf games/my-game/node_modules
```

Then change:

- `package.json`: the name, to `@hub/my-game`
- `src/manifest.ts`: the id (the same as the folder), name, number of players and settings
- `src/client/style.css` and `src/client/index.tsx`: the class `template`, to `my-game`

Use an original name, art and words. The repository is public, so do not name any commercial game.

| File | Contents |
|---|---|
| `src/manifest.ts` | What the hub needs to list the game |
| `src/view.ts` | Actions and views: what the rules and the screen share |
| `src/server/index.ts` | The rules. The browser never gets this code |
| `src/server/index.test.ts` | Tests of the rules, with the checks of the [testkit](../packages/game-testkit/README.md) |
| `src/client/index.tsx`, `style.css` | The screen |

## 2. Add it to the registry

All in `games/registry`:

1. `package.json`: add `"@hub/my-game": "workspace:*"` to the dependencies, then run `pnpm install`.
2. `src/index.ts`: add its manifest.
3. `src/server.ts`: add its rules.
4. `src/client.ts`: add its screen and its picture, under its id.

The picture is `src/client/art/picture.webp` of the game, 480 by 360 pixels, and `package.json` of the game exports it as `./picture.webp`, like in the other games. A test checks that the lists match. Now `pnpm dev` shows the game in every room.

## 3. Write the rules

- Decide first **who may know what**. List every secret in `secrets` of the testkit, or it cannot find a leak.
- **Give every phase a deadline,** and decide what happens when it passes: skip the turn, or do something harmless for the player. End the match, or put the player out, after a few in a row, or the others wait for someone who is gone.
- **Limit every list that actions can grow,** such as a history. Everyone gets the whole view after every action, so an endless list slows down all rooms.
- There is one deadline at a time. A game with several clocks gives the next one that runs out.
- **Teams and roles** are chosen in the game's own first phase. `winners` lists every seat of the winning team.
- Put whatever the screen needs to explain a change into the view, such as the last move. The screen only gets the newest view and may miss the ones between.
- Leave out nothing a player needs after a reload: the view is all they get back.
- Write a `bot`, so people can try the game alone. It gets the view of its seat, and takes a few seconds for each move. If bots cannot play the game well, say so in `botNote` of the manifest.

## 4. Write the screen

- It gets new props all the time: names change, players go offline, a new view arrives while an action is on its way.
- `@hub/game-sdk/ui` has `TurnSign`, which shows above the board whose turn it is and the time left, `TimeLeft`, only the countdown, `useAct`, which sends actions and gives the reason when one is refused, and `fly`, which lets something fly from one place to another. Check for reduced motion before you call it.
- Use the colours and classes of the hub, so the game follows light and dark mode:
  - colours: `--card`, `--text`, `--muted`, `--line`, `--accent`, `--on-accent`, `--good`, `--bad`
  - classes: `row`, `field`, `main` (the most important button), `muted`
- Start every selector of your own with the class of the game.
- Art goes into `src/client/art` and is used in `style.css`, so it loads with the game. Say in [ART.md](ART.md) where it is from, and keep to its rules.
- Never rely on colour or art alone. Say in words what happens, in a `TurnSign` or another element with `aria-live="polite"`.
- Everything works by keyboard. Use `aria-disabled` for a button that is only off for a moment: `disabled` takes the focus away.
- It fits a screen 320 pixels wide, and things to tap are at least 24 pixels.
- `mySeat` is null for a spectator.
- If the last move takes longer than a second to show, call `holdResult(true)` until it is over. The result waits for it. `useLastMove` of `@hub/game-sdk/ui` does that for a fixed time.
- The result covers the board when the match ends. If players still want to look at the board then, call `setResultLook({ beside: true })` in an effect, and it is above the board instead. With `note`, it also says what decided the match.

The hub shows the title, a large result over the board at the end, rematch and change game, and an error when the screen fails.

## 5. Test it

- The checks of the testkit, and unit tests of the rules.
- In `apps/server/src`: a player for it in `test-bots.ts`, and what each viewer may not see in `security.test.ts`. That test then attacks the game over real connections and reads every packet.
- A browser test in `e2e/tests` with a full match and a reload in the middle. `sea-battle.spec.ts` is an example.
- Its screens in `e2e/tests/accessibility.spec.ts`: at the start, during play and at the end.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`

Last, add the game to the table in the README.
