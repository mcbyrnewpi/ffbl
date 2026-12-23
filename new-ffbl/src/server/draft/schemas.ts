// Request bodies for the draft routes.
import { z } from 'zod';

export const MakePickBodySchema = z.object({ draftPickId: z.string().min(1), playerId: z.string().min(1) });
export const UndoPickBodySchema = z.object({ draftPickId: z.string().min(1) });
