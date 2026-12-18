-- Step 4b backfill: trade approvals keyed by team (PLAN DB5, DB6, T8).
--
-- Run BEFORE `prisma db push` of the 4b schema, while TradeApproval."userId" still
-- exists. It adds the columns that need data copied from "userId" and fills them;
-- `db push` then makes "teamId" required, adds the rest and drops "userId".
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/backfills/2026-12-18-trade-approvals-by-team.sql
--
-- Safe to re-run: columns are added only if missing and only empty values are filled.
-- Every check raises instead of guessing, and the whole script is one transaction.
-- Production needs none of this: the cutover import brings no trades.

BEGIN;

-- 1. Statuses being removed must be unused.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Trade" WHERE status::text IN ('APPROVED', 'VETOED')) THEN
    RAISE EXCEPTION 'Trades with status APPROVED or VETOED exist; decide what they become first.';
  END IF;
  -- The schema adds a foreign key from "initiatingTeamId" to "Team".
  IF EXISTS (SELECT 1 FROM "Trade" t WHERE NOT EXISTS (SELECT 1 FROM "Team" x WHERE x.id = t."initiatingTeamId")) THEN
    RAISE EXCEPTION 'Trades whose initiating team no longer exists; fix them first.';
  END IF;
END $$;

-- 2. New columns that need data from "userId".
ALTER TABLE "TradeApproval" ADD COLUMN IF NOT EXISTS "teamId" TEXT;
ALTER TABLE "TradeApproval" ADD COLUMN IF NOT EXISTS "decidedByUserId" TEXT;
ALTER TABLE "TradeApproval" ADD COLUMN IF NOT EXISTS "respondedAt" TIMESTAMP(3);
ALTER TABLE "TradeApproval" ADD COLUMN IF NOT EXISTS "decidedByName" TEXT;
ALTER TABLE "Trade" ADD COLUMN IF NOT EXISTS "proposedByUserId" TEXT;
ALTER TABLE "Trade" ADD COLUMN IF NOT EXISTS "proposedByName" TEXT;
ALTER TABLE "Trade" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3);

-- 3. Approval team = the approver's current team. Only valid when that team is in the
--    trade; a manager who has since moved teams would be mapped wrongly, so stop.
UPDATE "TradeApproval" a
SET "teamId" = u."teamId"
FROM "User" u
WHERE u.id = a."userId" AND a."teamId" IS NULL;

DO $$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(a.id, ', ') INTO bad
  FROM "TradeApproval" a
  JOIN "Trade" t ON t.id = a."tradeId"
  WHERE a."teamId" IS NULL
     OR NOT (
       a."teamId" = t."initiatingTeamId"
       OR EXISTS (SELECT 1 FROM "TradeAsset" x
                  WHERE x."tradeId" = t.id AND a."teamId" IN (x."fromTeamId", x."toTeamId"))
     );
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Approvals whose approver has no team, or a team outside the trade: %', bad;
  END IF;

  SELECT string_agg("tradeId" || '/' || "teamId", ', ') INTO bad
  FROM (SELECT "tradeId", "teamId" FROM "TradeApproval" GROUP BY 1, 2 HAVING count(*) > 1) d;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'More than one approval for the same trade and team: %', bad;
  END IF;
END $$;

-- 4. Who decided and when, for approvals already answered. updatedAt is the best
--    record of the moment.
UPDATE "TradeApproval"
SET "decidedByUserId" = "userId", "respondedAt" = "updatedAt"
WHERE status <> 'PENDING' AND "decidedByUserId" IS NULL;

-- 5. Proposer = the user on the initiating team's approval.
UPDATE "Trade" t
SET "proposedByUserId" = a."userId"
FROM "TradeApproval" a
WHERE a."tradeId" = t.id AND a."teamId" = t."initiatingTeamId" AND t."proposedByUserId" IS NULL;

-- 6. Name snapshots: the display name only, never the email (processed trades are public).
UPDATE "TradeApproval" a
SET "decidedByName" = u.name
FROM "User" u
WHERE u.id = a."decidedByUserId" AND a."decidedByName" IS NULL;

UPDATE "Trade" t
SET "proposedByName" = u.name
FROM "User" u
WHERE u.id = t."proposedByUserId" AND t."proposedByName" IS NULL;

-- 7. Closed trades: updatedAt is the best record of when they closed. Old cancelled
--    trades keep a null cancelReason: the old data can't tell declined from withdrawn.
UPDATE "Trade"
SET "closedAt" = "updatedAt"
WHERE status <> 'PENDING' AND "closedAt" IS NULL;

COMMIT;
