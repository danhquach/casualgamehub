import { z } from 'zod';
import { playerSchema } from './player.ts';

/** The game the host chose, with a value for every setting. The server checks both. */
export const chosenGameSchema = z.strictObject({
  id: z.string().max(50),
  config: z.record(z.string().max(50), z.union([z.string().max(100), z.number()])),
});

/** The same as in packages/game-sdk. */
export const seatIdSchema = z.templateLiteral(['seat-', z.int().min(1)]);

/** What everyone in the room may know about a match. What happens in it comes as a `view`. */
export const matchSchema = z.strictObject({
  matchId: z.uuid(),
  /** In the order of play. */
  seats: z.array(
    z.strictObject({
      id: seatIdSchema,
      /** As they are now, or were when they left. */
      player: playerSchema,
      /** One who left does not get the seat back. */
      status: z.enum(['online', 'offline', 'left']),
    }),
  ),
  /** `failed`: a bug in the game ended it. */
  status: z.enum(['playing', 'over', 'failed']),
  /** Once the match is over. Empty for a draw. */
  winners: z.array(seatIdSchema),
});

export type ChosenGame = z.infer<typeof chosenGameSchema>;
export type MatchInfo = z.infer<typeof matchSchema>;
