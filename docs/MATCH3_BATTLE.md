# Match-3 Battle: rules

Two players, each with their own board of gems. Lines of gems hurt the opponent. Both play at the same time, without turns. The server decides everything, and the numbers here are the ones to build and test against.

## Board

- 8 by 8 gems for each player. Both players and spectators see both boards.
- Six kinds, all equally likely, that differ in shape and colour:

| Gem | Effect of a line |
|---|---|
| Triangle, star, diamond, hexagon | Damage to the opponent |
| Heart | Health for the player, up to the health at the start |
| Shield | Shield for the player, up to 30. Damage takes the shield first |

- A new board has no line and at least one possible swap.
- Gems are drawn at the moment they fall in. The server does not have the next ones before, so there is nothing to look up or to leak. Only what a move has already done is sent, a moment before the screen has shown all of it.

## A move

1. A player swaps two gems next to each other, not diagonally. The swap has to make a line of at least three of a kind; otherwise it is refused, which costs nothing, not even time.
2. All lines are cleared at once. Lines of one kind that cross are one group.
3. Gems fall down, and new ones come in from the top.
4. If there are new lines, 2 and 3 happen again: a combo. Each time is one step.
5. If no swap is possible after that, the player gets a new board without ice. The same happens after 12 steps, so that every move ends. The effects of all steps still count.

The server works out the whole move at once, and its effects count at once. The next swap of the same player is possible after 0.45 seconds for each step, which is how long the screen shows it. A swap that comes up to 0.15 seconds early is accepted, because clocks differ a little, but the waiting times still add up in full. The other player can go on all the time.

## Strength

| Gems in the group | Strength | Ice |
|---|---|---|
| 3 | 3 | - |
| 4 | 6 | 2 gems |
| 5 | 10 | 4 gems |
| 6 or more | 3 more for each | 4 gems, not more |

- Every group gets 2 more strength in the second step of a move, 4 in the third, and 6 from the fourth on.
- The strength is the damage, the health or the shield, depending on the gem.

## Attack: ice

- Groups of four or more also freeze gems on the opponent's board, chosen by chance, whatever their kind.
- A frozen gem cannot be swapped. It still falls, and still counts for lines.
- Ice melts when a gem next to it is cleared.
- Ice never takes away the last possible swap.

## Start, end and ties

- The boards can be seen for 3 seconds before the first swap is possible.
- Who has no health left loses at once. Actions are carried out one at a time, in the order in which they reach the server, and each one completely. So both can never lose together: the first one wins.
- A match has a time limit. No swap counts after it. When it is over, more health wins. With the same health, more damage dealt wins (without what a shield took). If that is the same, too, it is a draw.
- A player who leaves loses. For someone who is offline, the match goes on: it is short, and they can come back.

## Settings

| Setting | Choices | Default |
|---|---|---|
| Health | 100, 150, 200 | 100 |
| Time limit | 2, 3 or 5 minutes | 3 minutes |

## Where the numbers come from

Simulated matches between random players, 300 for each case, without a time limit:

| Health | A swap every 1.5 s | A swap every 3 s |
|---|---|---|
| 100 | 1:20 | 2:05 |
| 150 | 2:05 | 3:25 |
| 200 | 2:50 | 4:35 |

- These are medians. The seconds are the time to think, without the time a move takes to show.
- With the default settings, most matches end before the time limit: about 85 of 100 between slow random players, and more between better ones. With 200 health, 5 minutes fit better than 3.
- With 150 health, a player who looks for the largest group won about 3 of 4 matches against one who takes any swap at the same speed. One who needs 2 seconds instead of 3 won about 9 of 10. So both a good eye and speed count.
- A first version multiplied the strength in combos. Then luck decided most matches, so combos now add to it.

## Accepted for now

- Speed is worth a lot. A program that swaps without thinking would beat any person. Rooms are for friends, so there is no protection against that beyond the waiting time.
- A slow connection costs time. The screen shows the own swap at once and catches up with the server, to keep that small.
