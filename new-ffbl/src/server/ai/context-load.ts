// Gathers a trade's facts for the AI (PLAN step 9): the players' stored MLB profiles and prospect
// rankings, their minor-league lines (fetched from MLB now, in one call), each pick's slot, and each
// team's standing and depth at the trade's positions. The shaping is in context.ts.
import { prisma } from '@/lib/prisma';
import { fetchPeople, MINORS_HYDRATE } from '@/server/mlb/client';
import { ageOn, leagueDate } from '@/server/roster/stats';
import { loadLeagueState } from '@/server/season/load';
import { draftRanks } from '@/server/season/standings';
import { loadDraftSlots } from '@/server/draft/order';
import { pickSpot } from '@/lib/picks';
import { clockState } from '@/server/draft/clock';
import { pickAsset, playerAsset, seasonNote, team, type DepthPlayer, type DraftMoment, type TradeContext } from './context';

type Minors = Parameters<typeof playerAsset>[0]['minors'];

/** Minor-league lines by MLB id. A failed fetch just leaves them out: the trade is still judged. */
async function loadMinors(mlbIds: number[]): Promise<Map<number, Minors>> {
  if (mlbIds.length === 0) return new Map();
  try {
    const people = await fetchPeople(mlbIds, MINORS_HYDRATE);
    return new Map(people.map((p) => [p.id, (p.stats ?? []) as Minors]));
  } catch (err) {
    console.error('Minor-league stats unavailable for the trade facts:', err);
    return new Map();
  }
}

/**
 * Whether the trade was made during the draft: the league is between compliance and the season (when
 * the draft happens), the order is set and picks are left, and the commissioner has opened the draft
 * or picks have started (so a pause mid-draft still counts).
 */
async function draftMoment(league: { phase: string; draftYear: number; draftOpen: boolean }): Promise<DraftMoment> {
  if (league.phase !== 'POST_COMPLIANCE') return null;
  const year = league.draftYear;
  const open = league.draftOpen;
  const picks = await prisma.draftPick.findMany({ where: { year }, select: { id: true, pickNumber: true, playerId: true, forfeitedAt: true } });
  const clock = clockState(picks);
  const made = picks.filter((p) => p.playerId).length;
  return clock.kind === 'on' && (open || made > 0) ? { year, onClock: clock.pick.pickNumber!, made } : null;
}

export async function loadTradeContext(tradeId: string, now: Date): Promise<TradeContext> {
  const trade = await prisma.trade.findUniqueOrThrow({
    where: { id: tradeId },
    select: {
      assets: {
        orderBy: { id: 'asc' },
        select: {
          fromTeamId: true,
          toTeamId: true,
          pickNameSnapshot: true,
          player: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              birthdate: true,
              level: true,
              status: true,
              mlbId: true,
              mlbRawData: true,
              positions: { select: { abbrev: true } },
              prospectRankings: { orderBy: { year: 'desc' }, take: 1, select: { year: true, rank: true, eta: true, scouting: true } },
            },
          },
          draftPick: { select: { year: true, round: true, pickNumber: true, originalOwnerId: true } },
        },
      },
    },
  });

  const teamIds = [...new Set(trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
  const [league, slots, teams, teamCount] = await Promise.all([
    loadLeagueState(),
    loadDraftSlots(),
    prisma.team.findMany({
      where: { id: { in: teamIds } },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        players: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            birthdate: true,
            level: true,
            status: true,
            positions: { select: { abbrev: true } },
            prospectRankings: { orderBy: { year: 'desc' }, take: 1, select: { year: true, rank: true } },
          },
        },
      },
    }),
    prisma.team.count(),
  ]);
  const standings = await prisma.seasonStanding.findMany({
    where: { year: league.standingsYear },
    select: { teamId: true, regularSeasonRank: true, finalRank: true, wins: true, losses: true, ties: true },
  });
  const ranks = draftRanks(standings);
  const minors = await loadMinors(trade.assets.flatMap((a) => (a.player?.mlbId ? [a.player.mlbId] : [])));

  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const name = (id: string) => teamName.get(id) ?? 'Unknown team';
  let players = 0;
  let picks = 0;
  // An asset row with neither a player nor a pick has nothing to say, so it's left out.
  const assets = trade.assets.flatMap((a) => {
    if (a.player) {
      const p = a.player;
      const raw = p.mlbRawData as { primaryPosition?: { abbreviation?: string }; currentTeam?: { name?: string } } | null;
      const ranking = p.prospectRankings[0];
      return playerAsset({
        key: `P${++players}`,
        name: `${p.firstName} ${p.lastName}`,
        from: name(a.fromTeamId),
        to: name(a.toTeamId),
        age: p.birthdate ? ageOn(p.birthdate, now) : null,
        position: p.positions[0]?.abbrev ?? raw?.primaryPosition?.abbreviation ?? null,
        level: p.level,
        status: p.status,
        mlbTeam: raw?.currentTeam?.name ?? null,
        raw: p.mlbRawData,
        minors: p.mlbId ? (minors.get(p.mlbId) ?? null) : null,
        prospect: ranking ? { year: ranking.year, rank: ranking.rank, eta: ranking.eta, scouting: ranking.scouting } : null,
      });
    }
    const k = a.draftPick;
    if (!k) return [];
    return pickAsset({
      key: `K${++picks}`,
      name: a.pickNameSnapshot ?? `${k.year} round ${k.round} pick`,
      from: name(a.fromTeamId),
      to: name(a.toTeamId),
      year: k.year,
      round: k.round,
      spot: pickSpot(k, slots),
      draftYear: league.draftYear,
      teamCount,
    });
  });

  // Depth: who else each team has at the positions the traded players play. The trade has already
  // gone through, so a team's players are its roster after the trade.
  const traded = new Set(trade.assets.flatMap((a) => (a.player ? [a.player.id] : [])));
  const positions = [...new Set(trade.assets.flatMap((a) => a.player?.positions.map((p) => p.abbrev) ?? []))];
  const depthFor = (players: (typeof teams)[number]['players']) =>
    positions.map((position) => ({
      position,
      players: players
        .filter((p) => !traded.has(p.id) && p.positions.some((x) => x.abbrev === position))
        .map(
          (p): DepthPlayer => ({
            name: `${p.firstName} ${p.lastName}`,
            level: p.level,
            age: p.birthdate ? ageOn(p.birthdate, now) : null,
            status: p.status,
            rank: p.prospectRankings[0] ?? null,
          }),
        ),
    }));
  const contextTeams = teams.map((t, i) => {
    const s = standings.find((r) => r.teamId === t.id);
    const rank = ranks.rank.get(t.id);
    return team({
      key: `T${i + 1}`,
      name: t.name,
      receives: assets.filter((a) => a.to === t.name).map((a) => a.key),
      sends: assets.filter((a) => a.from === t.name).map((a) => a.key),
      standing: s && rank ? { year: league.standingsYear, rank, teamCount, final: ranks.source === 'final', wins: s.wins, losses: s.losses, ties: s.ties } : null,
      depth: depthFor(t.players),
    });
  });

  const d = leagueDate(now);
  const asOf = `${d.year}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
  const draft = await draftMoment(league);
  return { version: 1, asOf, seasonNote: seasonNote(league, asOf, draft), ...(draft ? { draftNight: true } : {}), teams: contextTeams, assets };
}
