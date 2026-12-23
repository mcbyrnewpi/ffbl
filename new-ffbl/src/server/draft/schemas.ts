// Request bodies for the draft routes.
import { z } from 'zod';

export const MakePickBodySchema = z.object({ draftPickId: z.string().min(1), playerId: z.string().min(1) });
export const UndoPickBodySchema = z.object({ draftPickId: z.string().min(1) });
export const ForfeitPickBodySchema = z.object({ reason: z.string().max(200, 'Keep the reason under 200 characters.') });
