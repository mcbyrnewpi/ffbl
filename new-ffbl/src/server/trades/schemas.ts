// Request bodies for the trade routes, and the shape of corresponding moves.
import { z } from 'zod';

const id = z.string().min(1);

export const LevelSchema = z.enum(['MLB', 'AAA', 'AA', 'A']);
export const StatusSchema = z.enum(['ACTIVE', 'IL', 'IL_60', 'NA']);

/**
 * Moves a team commits to so the trade leaves its roster legal (escrow). Drops, level
 * changes and status changes are on the team's own players; placements give a level
 * to the players it receives in the trade.
 */
export const CorrespondingMovesSchema = z.object({
  drops: z.array(id).default([]),
  levelChanges: z.array(z.object({ playerId: id, newLevel: LevelSchema })).default([]),
  statusChanges: z.array(z.object({ playerId: id, newStatus: StatusSchema })).default([]),
  placements: z.array(z.object({ playerId: id, level: LevelSchema })).default([]),
});
export type CorrespondingMoves = z.infer<typeof CorrespondingMovesSchema>;
/** As sent by a client: every list is optional. */
export type CorrespondingMovesInput = z.input<typeof CorrespondingMovesSchema>;

export const NO_MOVES: CorrespondingMoves = { drops: [], levelChanges: [], statusChanges: [], placements: [] };

const MaybeMoves = CorrespondingMovesSchema.nullish();

export const TradeAssetInputSchema = z
  .object({
    fromTeamId: id,
    toTeamId: id,
    playerId: id.nullish(),
    draftPickId: id.nullish(),
  })
  .refine((a) => Boolean(a.playerId) !== Boolean(a.draftPickId), {
    message: 'Each asset must be exactly one player or one draft pick.',
  })
  .refine((a) => a.fromTeamId !== a.toTeamId, { message: 'An asset must move between two different teams.' });
export type TradeAssetInput = z.infer<typeof TradeAssetInputSchema>;

/** A note to the other teams with an offer: trimmed, at most 1,000 characters; empty means none. */
export const NoteSchema = z
  .string()
  .trim()
  .max(1000, 'Keep the note to 1,000 characters.')
  .nullish()
  .transform((v) => v || null);

export const ProposeBodySchema = z.object({
  initiatingTeamId: id,
  /** 0 or missing means the offer never expires. */
  expiresInDays: z.number().int().min(0).max(60).nullish(),
  assets: z.array(TradeAssetInputSchema).min(1, 'A trade needs at least one asset.'),
  correspondingMoves: MaybeMoves,
  counteringTradeId: id.nullish(),
  note: NoteSchema,
});
export type ProposeBody = z.infer<typeof ProposeBodySchema>;

export const ApproveBodySchema = z.object({ tradeId: id, correspondingMoves: MaybeMoves });
/** A team updating its moves on a trade held for them (or confirming them). */
export const UpdateMovesBodySchema = ApproveBodySchema;
export const DeclineBodySchema = z.object({ tradeId: id });

/** Read stored moves leniently: old rows hold JSON null or partial objects. */
export function readStoredMoves(value: unknown): CorrespondingMoves {
  const parsed = CorrespondingMovesSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : NO_MOVES;
}

/**
 * Every player of the team's own that the moves touch. Placements are left out: they're
 * on players the team doesn't own yet, so they never lock or commit anyone.
 */
export function movePlayerIds(moves: CorrespondingMoves): string[] {
  return [...moves.drops, ...moves.levelChanges.map((c) => c.playerId), ...moves.statusChanges.map((c) => c.playerId)];
}
