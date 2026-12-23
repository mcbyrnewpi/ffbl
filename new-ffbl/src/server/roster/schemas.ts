// The request body for a roster move (PATCH /api/players/[playerId]). Anything else the
// browser sends, such as a copy of the MLB profile, is dropped: the server fetches that itself.
import { z } from 'zod';
import { LevelSchema } from '@/server/trades/schemas';

export const MoveBodySchema = z.object({
  teamId: z.string().min(1).nullable().optional(),
  level: LevelSchema.nullable().optional(),
  status: z.enum(['ACTIVE', 'IL', 'IL_60', 'NA', 'SUSPENDED', 'RETIRED']).optional(),
  mlbId: z.number({ error: 'That is not a valid MLB id.' }).int('That is not a valid MLB id.').positive('That is not a valid MLB id.').nullable().optional(),
  retroactiveDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** POST /api/teams/[teamId]/placements: a level for each player being placed. */
export const PlacementsBodySchema = z.object({
  placements: z.array(z.object({ playerId: z.string().min(1), level: LevelSchema })).min(1, 'Choose a level for at least one player.').max(60),
});
