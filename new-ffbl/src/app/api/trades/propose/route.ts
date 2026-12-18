// src/app/api/trades/propose/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ApprovalStatus, TradeCancelReason, TradeStatus } from '@prisma/client';
import { Resend } from 'resend';
import { TradeProposedEmail } from '@/emails/TradeProposedEmail';
import { requireTeamManager } from '@/server/auth';
import { badRequest, conflict, forbidden, route } from '@/server/http';

const resend = new Resend(process.env.RESEND_API_KEY);

// Proposing counts as the proposing team's approval, so only its primary manager can
// propose (PLAN S1, decided 2026-12-18). The team comes from the body but must be the
// signed-in user's own.
export const POST = route(async (request: Request) => {
    const body = await request.json();
    // Destructure correspondingMoves
    const { initiatingTeamId, expiresInDays, assets, correspondingMoves, counteringTradeId } = body;

    // 1. Basic Payload Validation
    if (!initiatingTeamId || !Array.isArray(assets) || assets.length === 0) {
      throw badRequest("Invalid payload: Must include an initiating team and at least one asset.");
    }

    const viewer = await requireTeamManager(initiatingTeamId, { primary: true });
    // Name snapshot for trade history (display name only; never the email).
    const proposerName = (await prisma.user.findUnique({ where: { id: viewer.id }, select: { name: true } }))?.name ?? null;

    const isParty = (assets as { fromTeamId?: unknown; toTeamId?: unknown }[]).some((a) => a.fromTeamId === initiatingTeamId || a.toTeamId === initiatingTeamId);
    if (!isParty) throw badRequest("The proposing team must be part of the trade.");

    // --- TRADE DEADLINE CHECK ---
    const settings = await prisma.leagueSettings.findUnique({
      where: { id: 1 }
    });

    if (settings?.tradeDeadline && new Date() > settings.tradeDeadline) {
      throw forbidden("The FFBL trade deadline has passed. No new trades can be proposed at this time.");
    }
    // ------------------------------------

    // 2. Calculate the Expiration Date (if provided)
    let expiresAt: Date | null = null;
    if (expiresInDays) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiresInDays);
    }

    // 3. Extract all unique IDs needed for Snapshots
    const teamIds = new Set<string>();
    const playerIds = new Set<string>();
    const pickIds = new Set<string>();

    assets.forEach((asset: any) => {
      teamIds.add(asset.fromTeamId);
      teamIds.add(asset.toTeamId);
      if (asset.playerId) playerIds.add(asset.playerId);
      if (asset.draftPickId) pickIds.add(asset.draftPickId);
    });

    // 4. The Mega-Transaction
    const newTrade = await prisma.$transaction(async (tx) => {
      
      // --- Handle Counter Trades ---
      if (counteringTradeId) {
        // Only a pending trade that involves the proposing team can be countered;
        // otherwise anyone could cancel any trade by "countering" it.
        const original = await tx.trade.findUnique({
          where: { id: counteringTradeId },
          select: { status: true, initiatingTeamId: true, assets: { select: { fromTeamId: true, toTeamId: true } } },
        });
        const involved =
          original &&
          (original.initiatingTeamId === initiatingTeamId ||
            original.assets.some((a) => a.fromTeamId === initiatingTeamId || a.toTeamId === initiatingTeamId));
        if (!involved) throw forbidden("You can only counter a trade your team is part of.");
        if (original.status !== TradeStatus.PENDING) throw conflict(`That trade is already ${original.status}.`);

        // Close the old trade as countered; the new one links back to it (PLAN T8)
        const counteredAt = new Date();
        await tx.trade.update({
          where: { id: counteringTradeId },
          data: {
            status: TradeStatus.CANCELLED,
            cancelReason: TradeCancelReason.COUNTERED,
            cancelledByTeamId: initiatingTeamId,
            closedAt: counteredAt,
          }
        });

        // A counter is the countering team's answer to the original, so record
        // it as their response; the trade's cancelReason says it was a counter.
        await tx.tradeApproval.updateMany({
          where: { tradeId: counteringTradeId, teamId: initiatingTeamId, status: ApprovalStatus.PENDING },
          data: {
            status: ApprovalStatus.REJECTED,
            decidedByUserId: viewer.id,
            decidedByName: proposerName,
            respondedAt: counteredAt,
          }
        });
      }

      // --- 🏗️ SNAPSHOT GATHERING ---
      
      // Fetch Teams
      const teams = await tx.team.findMany({
        where: { id: { in: Array.from(teamIds) } },
        select: { id: true, name: true }
      });
      const teamMap = new Map(teams.map(t => [t.id, t.name]));

      // Fetch Players
      const players = await tx.player.findMany({
        where: { id: { in: Array.from(playerIds) } },
        select: { id: true, firstName: true, lastName: true }
      });
      const playerMap = new Map(players.map(p => [p.id, `${p.firstName} ${p.lastName}`]));

      // Fetch Draft Picks (including the Original Owner for the lore string)
      const picks = await tx.draftPick.findMany({
        where: { id: { in: Array.from(pickIds) } },
        include: { originalOwner: { select: { name: true } } }
      });
      
      const pickMap = new Map(picks.map(p => {
        // Helper to add 'st', 'nd', 'rd', 'th'
        const suffix = ["st", "nd", "rd"][((p.round + 90) % 100 - 10) % 10 - 1] || "th";
        const pickString = `${p.year} ${p.round}${suffix} Round Pick (${p.originalOwner.name})`;
        return [p.id, pickString];
      }));

      // --- 🚀 A: Create the Trade and nested Assets ---
      const trade = await tx.trade.create({
        data: {
          initiatingTeamId,
          proposedByUserId: viewer.id,
          proposedByName: proposerName,
          counteredFromTradeId: counteringTradeId || null,
          expiresAt,
          status: TradeStatus.PENDING,
          assets: {
            create: assets.map((asset: any) => ({
              fromTeamId: asset.fromTeamId,
              toTeamId: asset.toTeamId,
              playerId: asset.playerId || null,
              draftPickId: asset.draftPickId || null,
              
              // Injecting the historical snapshots!
              fromTeamNameSnapshot: teamMap.get(asset.fromTeamId) || 'Unknown Team',
              toTeamNameSnapshot: teamMap.get(asset.toTeamId) || 'Unknown Team',
              playerNameSnapshot: asset.playerId ? playerMap.get(asset.playerId) : null,
              pickNameSnapshot: asset.draftPickId ? pickMap.get(asset.draftPickId) : null,
            })),
          },
        },
        include: {
          assets: true, 
        },
      });

      // --- 🔒 B: The Roster Freeze ---
      const tradePlayerIds = trade.assets
        .filter((a) => a.playerId && a.fromTeamId === initiatingTeamId)
        .map((a) => a.playerId as string);
        
      const tradePickIds = trade.assets
        .filter((a) => a.draftPickId && a.fromTeamId === initiatingTeamId)
        .map((a) => a.draftPickId as string);

      // Extract players from the initiator's corresponding moves
      const escrowPlayerIds: string[] = [];
      if (correspondingMoves) {
        if (correspondingMoves.drops) escrowPlayerIds.push(...correspondingMoves.drops);
        if (correspondingMoves.levelChanges) escrowPlayerIds.push(...correspondingMoves.levelChanges.map((c: any) => c.playerId));
        if (correspondingMoves.statusChanges) escrowPlayerIds.push(...correspondingMoves.statusChanges.map((c: any) => c.playerId));
      }

      // Combine traded players and escrow players into one unique array
      const allPlayersToLock = [...new Set([...tradePlayerIds, ...escrowPlayerIds])];

      if (allPlayersToLock.length > 0) {
        await tx.player.updateMany({
          where: { id: { in: allPlayersToLock } },
          data: { isTradeLocked: true },
        });
      }

      if (tradePickIds.length > 0) {
        await tx.draftPick.updateMany({
          where: { id: { in: tradePickIds } },
          data: { isTradeLocked: true },
        });
      }

      // --- 🔑 C: Figure out unique teams and create Approvals (Double-Lock Ready) ---
      const allTeamIds = trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]);
      const uniqueTeamIds = [...new Set(allTeamIds)] as string[];

      const teamManagers = await tx.user.findMany({
        where: {
          teamId: { in: uniqueTeamIds },
          isPrimaryManager: true, 
        },
        select: { id: true, teamId: true }, 
      });

      for (const teamId of uniqueTeamIds) {
        if (!teamManagers.some(m => m.teamId === teamId)) {
          const name = teamMap.get(teamId) ?? teamId;
          throw conflict(`Cannot propose trade: ${name} has no primary manager.`);
        }
      }

      // One approval per team (PLAN DB5). Proposing is the proposing team's approval,
      // which also carries its corresponding moves.
      const now = new Date();
      const approvalData = uniqueTeamIds.map((teamId) => {
        const isProposer = teamId === initiatingTeamId;
        return {
          tradeId: trade.id,
          teamId,
          status: isProposer ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING,
          decidedByUserId: isProposer ? viewer.id : null,
          decidedByName: isProposer ? proposerName : null,
          respondedAt: isProposer ? now : null,
          correspondingMoves: isProposer ? correspondingMoves : null
        };
      });

      await tx.tradeApproval.createMany({
        data: approvalData
      });

      // --- 📦 Return the fully assembled trade out of the transaction ---
      return await tx.trade.findUnique({
        where: { id: trade.id },
        include: {
          assets: true,
          approvals: true
        }
      });
    });

    // ==========================================
    // 📧 SEND "TRADE PROPOSED" NOTIFICATIONS
    // ==========================================
    if (newTrade) {
      try {
        // 1. Identify which teams are receiving this proposal (exclude the initiator)
        const allTeamIds = newTrade.assets.flatMap(a => [a.fromTeamId, a.toTeamId]);
        const receivingTeamIds = [...new Set(allTeamIds)].filter(id => id !== initiatingTeamId);

        let recipientEmails: string[] = [];

        // 2. Check for staging/test override
        if (process.env.TEST_EMAIL_OVERRIDE) {
          console.log(`🧪 [STAGING OVERRIDE] Sending Proposal to: ${process.env.TEST_EMAIL_OVERRIDE}`);
          recipientEmails = [process.env.TEST_EMAIL_OVERRIDE];
        } else {
          // 3. Production: Fetch emails for the primary managers of the receiving teams
          const receivingManagers = await prisma.user.findMany({
            where: {
              teamId: { in: receivingTeamIds },
              email: { not: null }
            },
            select: { email: true }
          });
          recipientEmails = receivingManagers.map(m => m.email as string);
        }

        if (recipientEmails.length > 0) {
          // 4. Group the assets by team for the email UI
          const groupedAssets: Record<string, string[]> = {};
          let initiatingTeamName = 'A manager';

          newTrade.assets.forEach(asset => {
            const toTeamName = asset.toTeamNameSnapshot || 'Unknown Team';
            if (asset.fromTeamId === initiatingTeamId) {
              initiatingTeamName = asset.fromTeamNameSnapshot || 'A manager';
            }

            const assetName = asset.playerNameSnapshot 
              ? asset.playerNameSnapshot 
              : asset.pickNameSnapshot || 'Draft Pick';
              
            if (!groupedAssets[toTeamName]) {
              groupedAssets[toTeamName] = [];
            }
            groupedAssets[toTeamName].push(assetName);
          });

          const tradeDetails = Object.keys(groupedAssets)
            .sort((a, b) => a.localeCompare(b))
            .map(teamName => ({
              teamName,
              assets: groupedAssets[teamName]
            }));

          // 5. Fire off the email
          const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
          await resend.emails.send({
            from: process.env.EMAIL_FROM || 'FFBL Commissioner <onboarding@resend.dev>',
            to: recipientEmails,
            subject: `FFBL TRADE OFFER: A trade has been proposed to you by ${initiatingTeamName}`,
            react: TradeProposedEmail({
              initiatingTeamName,
              tradeDetails,
              tradeId: newTrade.id,
              appUrl
            })
          });
          
          console.log(`Sent trade proposal email to ${recipientEmails.length} managers.`);
        }
      } catch (emailErr) {
        console.error("Non-fatal error: Failed to send proposal email:", emailErr);
      }
    }

    // 4. Send the successful response back to the frontend
    return NextResponse.json(newTrade, { status: 201 });
});