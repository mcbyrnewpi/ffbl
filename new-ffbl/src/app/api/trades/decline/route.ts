// src/app/api/trades/decline/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ApprovalStatus, TradeCancelReason, TradeStatus } from '@prisma/client';
import { requireSession } from '@/server/auth';
import { badRequest, conflict, forbidden, notFound, route } from '@/server/http';

// Declining (a receiving team) or withdrawing (the proposer) is done by the signed-in
// user, never an id from the request body (PLAN S1). Primary managers only (2026-12-18).
export const POST = route(async (request: Request) => {
    const viewer = await requireSession();
    // Name snapshot for trade history (display name only; never the email).
    const viewerName = (await prisma.user.findUnique({ where: { id: viewer.id }, select: { name: true } }))?.name ?? null;
    const body = await request.json();
    const { tradeId } = body;

    if (!tradeId) throw badRequest('Missing tradeId.');
    if (!viewer.isPrimaryManager || !viewer.teamId) {
      throw forbidden("Only a team's primary manager can decline or withdraw trades.");
    }

    const result = await prisma.$transaction(async (tx) => {
      // 1. Fetch the trade and all its assets
      const trade = await tx.trade.findUnique({
        where: { id: tradeId },
        include: {
          approvals: true,
          assets: true,
        },
      });

      if (!trade) throw notFound("Trade not found.");
      if (trade.status !== 'PENDING') throw conflict(`Trade is already ${trade.status}.`);

      // 2. Identify who is clicking the button
      const isProposer = trade.initiatingTeamId === viewer.teamId;
      const userApproval = trade.approvals.find(a => a.teamId === viewer.teamId);

      if (!isProposer && !userApproval) {
        throw forbidden("You are not part of this trade.");
      }

      // 3. If a receiver is rejecting it, log their specific ticket as cancelled
      if (userApproval && !isProposer) {
         await tx.tradeApproval.update({
           where: { id: userApproval.id },
           data: { status: ApprovalStatus.REJECTED, decidedByUserId: viewer.id, decidedByName: viewerName, respondedAt: new Date() }
         });
      }

      // 4. Close the parent trade, recording why and by whom (PLAN T8)
      await tx.trade.update({
        where: { id: tradeId },
        data: {
          status: TradeStatus.CANCELLED,
          cancelReason: isProposer ? TradeCancelReason.WITHDRAWN : TradeCancelReason.DECLINED,
          cancelledByTeamId: viewer.teamId,
          closedAt: new Date(),
        }
      });

      // 5. The Master Key: Break ALL padlocks associated with this trade
      const playerIds = trade.assets.filter(a => a.playerId).map(a => a.playerId as string);
      const pickIds = trade.assets.filter(a => a.draftPickId).map(a => a.draftPickId as string);

      // Gather all escrow players from every approval ticket
      const escrowPlayerIds: string[] = [];
      trade.approvals.forEach(approval => {
        if (approval.correspondingMoves) {
          const moves = approval.correspondingMoves as any;
          if (moves.drops) escrowPlayerIds.push(...moves.drops);
          if (moves.levelChanges) escrowPlayerIds.push(...moves.levelChanges.map((c: any) => c.playerId));
          if (moves.statusChanges) escrowPlayerIds.push(...moves.statusChanges.map((c: any) => c.playerId));
        }
      });

      const allPlayersToUnlock = [...new Set([...playerIds, ...escrowPlayerIds])];

      if (allPlayersToUnlock.length > 0) {
        await tx.player.updateMany({
          where: { id: { in: playerIds } },
          data: { isTradeLocked: false }
        });
      }

      if (pickIds.length > 0) {
        await tx.draftPick.updateMany({
          where: { id: { in: pickIds } },
          data: { isTradeLocked: false }
        });
      }

      return { 
        status: isProposer ? "Trade successfully cancelled." : "Trade successfully rejected.", 
        tradeId 
      };
    });

    return NextResponse.json(result, { status: 200 });
});