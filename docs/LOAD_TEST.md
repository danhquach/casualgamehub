# Load test

```sh
pnpm --filter @hub/server load        # 60 seconds of play, then about 2 minutes of rooms that come and go
pnpm --filter @hub/server load 300    # 5 minutes of play
```

The script starts the real server in a process of its own, without rate limits, and connects 200 players to it. It ends with PASSED or FAILED: it also fails if there were too few moves to mean anything.

1. **Play:** 50 rooms with 4 players each play all games, about a quarter of the rooms each. In games for two, the others watch. Everyone makes a move every second if they can, and the host starts the next match.
2. **Rooms that come and go:** 120 times, all 50 rooms are left and made again with a new match. In half of them the players leave, in the others they lose the connection. Then no room may be left, and the memory may not grow from the middle to the end by more than 0.5 MB.

## Results

December 2026, Node 22 on a laptop with an Apple processor, server and players on the same machine:

| | Result | Limit |
|---|---|---|
| Answer to an action, 99th percentile | 4 ms (longest 9 ms) | 100 ms |
| View to a player, 99th percentile | 1 ms (longest 8 ms) | 100 ms |
| Errors on the server | 0 | 0 |
| Processor | 8% of one core | |
| Memory of the process | 91 MB | 512 MB on Render |
| Memory growth over 3000 rooms | 0.2 MB | 0.5 MB |
| Rooms that were left | 0 | 0 |

A run of 220 rounds showed that the memory grows by about 1 MB in the first 60 rounds, while Node fills its caches, and then stays the same.

## What this means for the live server

- Memory is no problem.
- The times do not include the network, which adds the way to the server and back.
- The free plan of Render has a tenth of a core, which is probably slower than one of the laptop. 50 full rooms that play this fast would use all of it, so moves would get slow. A few groups of friends at once are far below that. For more, the smallest paid plan is the first step.
