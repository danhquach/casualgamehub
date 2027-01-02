# Match-3 Battle: rules

Two players, each with their own board of gems and their own health. Lines of gems charge the skills of five elements, and the skills do the fighting. Both play at the same time, without turns. The server decides everything, and the numbers here are the ones to build and test against.

## Board

- 8 by 8 gems for each player. Both players and spectators see both boards.
- Five kinds, one for each element, all equally likely. They differ in shape and colour:

| Element | Gem | Skill when full |
|---|---|---|
| Fire | Red flame | 16 damage |
| Metal | Yellow sword | 12 damage, and defence does not help against it |
| Ice | Blue snowflake | 10 damage, and freezes 3 gems of the opponent |
| Earth | Brown shield | 12 defence for the player, up to 30 |
| Wood | Green cross | 12 health for the player, up to the health at the start |

- A new board has no line and at least one possible swap.
- Gems are drawn at the moment they fall in. The server does not have the next ones before, so there is nothing to look up or to leak. Only what a move has already done is sent, a moment before the screen has shown all of it.

## A move

1. A player swaps two gems next to each other, not diagonally. The swap has to make a line of at least three of a kind; otherwise it is refused, which costs nothing, not even time.
2. All lines are cleared at once. Lines of one kind that cross are one group.
3. Gems fall down, and new ones come in from the top.
4. If there are new lines, 2 and 3 happen again: a combo. Each time is one step.
5. If no swap is possible after that, the player gets a new board without ice. The same happens after 12 steps, so that every move ends. The effects of all steps still count.

The server works out the whole move at once, and its effects count at once. The screen shows them step by step: charge flies to the skills, and health and defence change when a skill arrives. Only ice is there at once, as those gems can no longer be swapped. The next swap of the same player is possible after 0.45 seconds for each step, which is how long the screen shows it. A swap that comes up to 0.15 seconds early is accepted, because clocks differ a little, but the waiting times still add up in full. The other player can go on all the time.

## Charge and skills

A line does nothing but charge the skill of its element. All skills start empty, and a skill is full at 10.

| Gems in the group | Charge |
|---|---|
| 3 | 3 |
| 4 | 5 |
| 5 | 8 |
| 6 or more | 3 more for each |

- Every group charges 1 more in the second step of a move, 2 in the third, and 3 from the fourth on.
- A full skill is used by itself, at the end of the move that filled it. What is left over stays as charge. With enough charge, it is used more than once.
- If a move fills more than one skill, they are used in the order of the table above.
- Both players and spectators see the charge of every skill, and each skill that is used.
- Defence is hit before health, except by metal.

## Frozen gems

- The ice skill freezes gems on the opponent's board, chosen by chance, whatever their kind.
- A frozen gem cannot be swapped. It still falls, and still counts for lines.
- Ice melts when a gem next to it is cleared.
- Ice never takes away the last possible swap.

## Start, end and ties

- The match starts when both players have pressed **Ready**. Everyone sees who is ready. Until the other one is, too, a player can take it back. Bots are ready by themselves, and a rematch asks again.
- Until then there are no gems, so waiting gives no time to plan, and the time of the match does not run. There is no time limit for it: an idle player holds the match until someone leaves. Who leaves loses, as during the match.
- Then the gems are drawn, and can be seen for 3 seconds before the first swap is possible.
- Who has no health left loses at once. Actions are carried out one at a time, in the order in which they reach the server, and each one completely. So both can never lose together: the first one wins.
- A match has a time limit. No swap counts after it. When it is over, more health wins. With the same health, more damage dealt wins (without what defence took). If that is the same, too, it is a draw.
- A player who leaves loses. For someone who is offline, the match goes on: it is short, and they can come back.

## Layout

On a wide screen, both boards are next to each other. Each player chooses for their own screen, before or during the match:

| Choice | Default | Other |
|---|---|---|
| Side of the own board | Left | Right |
| Size of the own board | As large as the other one | Larger, with the skills next to it instead of below |

The choice is saved on the device (`match3-battle.layout` in `localStorage`), as one of four known texts. Anything else there gives the default. It is never sent. On a phone, the own board is always the large one, below the small one of the opponent, so there is nothing to choose.

## Settings

| Setting | Choices | Default |
|---|---|---|
| Health | 100, 150, 200 | 150 |
| Time limit | 2, 3 or 5 minutes | 3 minutes |

## Where the numbers come from

Simulated matches between random players, 300 for each case, without a time limit:

| Health | A swap every 1.5 s | A swap every 3 s |
|---|---|---|
| 100 | 1:05 | 1:45 |
| 150 | 1:45 | 2:50 |
| 200 | 2:30 | 3:55 |

- These are medians. The seconds are the time to think, without the time a move takes to show.
- With the default settings, two players who look for the largest group need 1:35 with 2 seconds to think, 2:05 with 3 and 2:45 with 4. Then 2, 11 and 36 of 100 matches go to the time limit. With 200 health, 5 minutes fit better than 3.
- **No skill is clearly the best.** Players who each prefer another element won between 45 and 59 of 100 matches against each other, in all pairs. Against one who just looks for the largest group, each of them won 41 to 46.
- A player who looks for the largest group won 87 of 100 matches against one who takes any swap at the same speed. One who needs 2 seconds instead of 3 won 93. So both a good eye and speed count.

## Accepted for now

- Speed is worth a lot. A program that swaps without thinking would beat any person. Rooms are for friends, so there is no protection against that beyond the waiting time.
- A slow connection costs time. The screen shows the own swap at once and catches up with the server, to keep that small.
