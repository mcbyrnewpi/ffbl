// scripts/import-modern-content.ts
//
// Copies hand-entered "modern era" content (content that does not exist in the
// legacy Rails DB) from a SOURCE database into the DATABASE_URL target after a
// fresh legacy migration.
//
// Row ids are CUIDs generated during migration, so they differ between databases.
// Every foreign key is re-mapped by natural key:
//   Team -> name, User -> email, Player -> legacyId (fallback mlbId),
//   LeagueDocument -> slug, Season -> year.
//
// The source connection is opened read-only. The target must be localhost
// unless --allow-remote-target is passed.
//
// Usage (from new-ffbl/):
//   SOURCE_DATABASE_URL="<direct url>" npx tsx scripts/import-modern-content.ts [--dry-run] [--allow-remote-target]
//
// Copies: Team branding, Season, SeasonStanding, TeamHallOfFame, ProspectRanking
// (+ Player prospect badge fields), Announcement, LeagueRecord, LeagueDocument.
// Does NOT copy: LeagueSettings, users, rosters, picks, trades, transactions.

import 'dotenv/config';
import pg from 'pg';
import { PrismaClient, Prisma, RecordType } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const DRY_RUN = process.argv.includes('--dry-run');
const ALLOW_REMOTE = process.argv.includes('--allow-remote-target');

const sourceUrl = process.env.SOURCE_DATABASE_URL;
const targetUrl = process.env.DATABASE_URL;

function host(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return '(unparseable)';
  }
}

if (!sourceUrl || !targetUrl) {
  console.error('SOURCE_DATABASE_URL and DATABASE_URL must both be set.');
  process.exit(1);
}
if (sourceUrl === targetUrl) {
  console.error('SOURCE_DATABASE_URL and DATABASE_URL are the same database. Refusing.');
  process.exit(1);
}
const targetHost = host(targetUrl);
if (!['localhost', '127.0.0.1'].includes(targetHost) && !ALLOW_REMOTE) {
  console.error(`Target host is ${targetHost}, not localhost. Pass --allow-remote-target if you mean it.`);
  process.exit(1);
}

console.log(`Source: ${host(sourceUrl)} (read-only)`);
console.log(`Target: ${targetHost}${DRY_RUN ? '  [DRY RUN, no writes]' : ''}\n`);

const source = new pg.Pool({
  connectionString: sourceUrl,
  options: '-c default_transaction_read_only=on',
});
const targetPool = new pg.Pool({ connectionString: targetUrl });
const prisma = new PrismaClient({ adapter: new PrismaPg(targetPool as any) });

async function q<T = any>(sql: string): Promise<T[]> {
  return (await source.query(sql)).rows as T[];
}

const warnings: string[] = [];
const warn = (m: string) => warnings.push(m);

async function main() {
  // ---------- Build natural-key maps (source id -> target id) ----------
  const [srcTeams, tgtTeams] = await Promise.all([
    q<{ id: string; name: string }>(`SELECT id, name FROM "Team"`),
    prisma.team.findMany({ select: { id: true, name: true } }),
  ]);
  const tgtTeamByName = new Map(tgtTeams.map((t) => [t.name, t.id]));
  const teamMap = new Map<string, string>();
  for (const t of srcTeams) {
    const id = tgtTeamByName.get(t.name);
    if (id) teamMap.set(t.id, id);
    else warn(`Team "${t.name}" exists in source but not target (renamed?)`);
  }

  const [srcUsers, tgtUsers] = await Promise.all([
    q<{ id: string; email: string }>(`SELECT id, email FROM "User"`),
    prisma.user.findMany({ select: { id: true, email: true } }),
  ]);
  const tgtUserByEmail = new Map(
    tgtUsers.filter((u) => u.email).map((u) => [u.email!.toLowerCase(), u.id])
  );
  const userMap = new Map<string, string>();
  let unmatchedUsers = 0;
  for (const u of srcUsers) {
    const id = tgtUserByEmail.get(u.email.toLowerCase());
    if (id) userMap.set(u.id, id);
    else unmatchedUsers++;
  }
  if (unmatchedUsers) warn(`${unmatchedUsers} source user(s) have no matching email in target (test accounts?)`);
  const fallbackAuthor = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } });

  const [srcPlayers, tgtPlayers] = await Promise.all([
    q<{ id: string; legacyId: number | null; mlbId: number | null }>(
      `SELECT id, "legacyId", "mlbId" FROM "Player"`
    ),
    prisma.player.findMany({ select: { id: true, legacyId: true, mlbId: true } }),
  ]);
  const tgtByLegacy = new Map(tgtPlayers.filter((p) => p.legacyId != null).map((p) => [p.legacyId!, p.id]));
  const tgtByMlb = new Map(tgtPlayers.filter((p) => p.mlbId != null).map((p) => [p.mlbId!, p.id]));
  const playerMap = new Map<string, string>();
  for (const p of srcPlayers) {
    const id =
      (p.legacyId != null ? tgtByLegacy.get(p.legacyId) : undefined) ??
      (p.mlbId != null ? tgtByMlb.get(p.mlbId) : undefined);
    if (id) playerMap.set(p.id, id);
  }

  console.log(
    `Mapped: teams ${teamMap.size}/${srcTeams.length}, users ${userMap.size}/${srcUsers.length}, players ${playerMap.size}/${srcPlayers.length}\n`
  );

  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

  const write = async (fn: () => Promise<unknown>) => {
    if (!DRY_RUN) await fn();
  };

  // ---------- Team branding ----------
  const teamRows = await q(`SELECT * FROM "Team"`);
  for (const t of teamRows) {
    const id = teamMap.get(t.id);
    if (!id) continue;
    await write(() =>
      prisma.team.update({
        where: { id },
        data: {
          logoUrl: t.logoUrl,
          motto: t.motto,
          aaaAffiliateName: t.aaaAffiliateName,
          aaAffiliateName: t.aaAffiliateName,
          aAffiliateName: t.aAffiliateName,
          aaaLogoUrl: t.aaaLogoUrl,
          aaLogoUrl: t.aaLogoUrl,
          aLogoUrl: t.aLogoUrl,
        },
      })
    );
    bump('team branding');
  }

  // ---------- Seasons (source wins: it has commissioner edits) ----------
  for (const s of await q(`SELECT * FROM "Season"`)) {
    const data = {
      ffblChampion: s.ffblChampion,
      playoffMvp: s.playoffMvp,
      regularSeasonBest: s.regularSeasonBest,
      alChamp: s.alChamp,
      nlChamp: s.nlChamp,
      mlbMvp: s.mlbMvp,
      mlbCyYoung: s.mlbCyYoung,
      mlbRoy: s.mlbRoy,
    };
    await write(() => prisma.season.upsert({ where: { year: s.year }, update: data, create: { year: s.year, ...data } }));
    bump('seasons');
  }

  // ---------- Standings ----------
  for (const r of await q(`SELECT * FROM "SeasonStanding"`)) {
    const teamId = teamMap.get(r.teamId);
    if (!teamId) {
      warn(`Standing ${r.year} "${r.teamName}" skipped: team not mapped`);
      continue;
    }
    const data = {
      teamName: r.teamName,
      division: r.division,
      regularSeasonRank: r.rank,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      pct: r.pct,
      isPlayoffTeam: r.isPlayoffTeam,
    };
    await write(() =>
      prisma.seasonStanding.upsert({
        where: { year_teamId: { year: r.year, teamId } },
        update: data,
        create: { year: r.year, teamId, ...data },
      })
    );
    bump('standings');
  }

  // ---------- Hall of Fame ----------
  for (const h of await q(`SELECT * FROM "TeamHallOfFame"`)) {
    const teamId = teamMap.get(h.teamId);
    const playerId = playerMap.get(h.playerId);
    if (!teamId || !playerId) {
      warn(`Hall of Fame entry ${h.id} skipped: team or player not mapped`);
      continue;
    }
    const data = { inductionYear: h.inductionYear, blurb: h.blurb };
    await write(() =>
      prisma.teamHallOfFame.upsert({
        where: { teamId_playerId: { teamId, playerId } },
        update: data,
        create: { teamId, playerId, ...data },
      })
    );
    bump('hall of fame');
  }

  // ---------- Prospect rankings + Player badge fields ----------
  for (const r of await q(`SELECT * FROM "ProspectRanking"`)) {
    const playerId = playerMap.get(r.playerId);
    if (!playerId) {
      warn(`Prospect ranking ${r.year} #${r.rank} skipped: player not mapped`);
      continue;
    }
    const data = { rank: r.rank, eta: r.eta, scouting: r.scouting ?? Prisma.JsonNull };
    await write(() =>
      prisma.prospectRanking.upsert({
        where: { playerId_year: { playerId, year: r.year } },
        update: data,
        create: { playerId, year: r.year, ...data },
      })
    );
    bump('prospect rankings');
  }
  for (const p of await q(
    `SELECT id, "isTop100", "prospectRank", "prospectEta" FROM "Player" WHERE "isTop100" = true OR "prospectRank" IS NOT NULL`
  )) {
    const id = playerMap.get(p.id);
    if (!id) continue;
    await write(() =>
      prisma.player.update({
        where: { id },
        data: { isTop100: p.isTop100, prospectRank: p.prospectRank, prospectEta: p.prospectEta },
      })
    );
    bump('player prospect badges');
  }

  // ---------- League documents (by slug) ----------
  for (const d of await q(`SELECT * FROM "LeagueDocument"`)) {
    const data = {
      title: d.title,
      content: d.content,
      updatedById: d.updatedById ? userMap.get(d.updatedById) ?? null : null,
    };
    await write(() =>
      prisma.leagueDocument.upsert({ where: { slug: d.slug }, update: data, create: { slug: d.slug, ...data } })
    );
    bump('documents');
  }

  // ---------- League records (source set replaces the seeded set) ----------
  const records = await q(`SELECT * FROM "LeagueRecord"`);
  if (records.length) {
    await write(async () => {
      await prisma.$transaction([
        prisma.leagueRecord.deleteMany({}),
        prisma.leagueRecord.createMany({
          data: records.map((r) => ({
            type: r.type as RecordType,
            title: r.title,
            recordHolder: r.recordHolder,
            value: r.value,
            yearSet: r.yearSet,
            description: r.description,
            createdAt: r.createdAt,
          })),
        }),
      ]);
    });
    counts['league records'] = records.length;
  }

  // ---------- Announcements (dedupe on title + createdAt) ----------
  for (const a of await q(`SELECT * FROM "Announcement"`)) {
    const authorId = userMap.get(a.authorId) ?? fallbackAuthor?.id;
    if (!authorId) {
      warn(`Announcement "${a.title}" skipped: no author`);
      continue;
    }
    const exists = await prisma.announcement.findFirst({ where: { title: a.title, createdAt: a.createdAt } });
    if (exists) continue;
    await write(() =>
      prisma.announcement.create({
        data: { title: a.title, content: a.content, isPinned: a.isPinned, authorId, createdAt: a.createdAt },
      })
    );
    bump('announcements');
  }

  console.log(DRY_RUN ? 'Would copy:' : 'Copied:');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(24)} ${v}`);
  if (warnings.length) {
    console.log(`\nWarnings (${warnings.length}):`);
    for (const w of warnings) console.log(`  - ${w}`);
  }

  const srcSettings = (await q(`SELECT * FROM "LeagueSettings" WHERE id = 1`))[0];
  if (srcSettings) {
    console.log('\nSource LeagueSettings (not copied, review manually):');
    const { id, updatedAt, ...rest } = srcSettings;
    console.log(' ', JSON.stringify(rest));
  }
}

main()
  .catch((e) => {
    console.error('Import failed:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await source.end();
    await targetPool.end();
  });
