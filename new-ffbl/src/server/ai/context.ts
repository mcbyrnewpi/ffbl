// The facts the AI judges a trade from (PLAN step 9), built in code, never by the model. Every
// fact has an id (P1.season, K1.slot, T2.standing) that the verdict must cite, and the grounding
// check holds the verdict's numbers to these facts. Pure; context-load.ts gathers the inputs.
// Snapshotted when the trade completes, so a later retry judges it as it stood that day.

export type Fact = { id: string; text: string };
export type ContextAsset = { key: string; kind: 'PLAYER' | 'PICK'; name: string; from: string; to: string; facts: Fact[] };
export type ContextTeam = { key: string; name: string; receives: string[]; sends: string[]; facts: Fact[] };
// draftNight: the trade was made while the draft was live (owner, 2027-01-01), so the scripts play it as a draft-night deal.
export type TradeContext = { version: 1; asOf: string; seasonNote: string; draftNight?: boolean; teams: ContextTeam[]; assets: ContextAsset[] };

/** A player's FFBL status in words, never the raw enum (the model repeats it: "IL_60"). */
export function statusText(status: string): string {
  return ({ IL: 'on the IL', IL_60: 'on the 60-day IL', NA: 'on the NA list', SUSPENDED: 'suspended', RETIRED: 'retired' } as Record<string, string>)[status] ?? status;
}

/** The draft as the trade found it, when the trade was made during it; null otherwise. */
export type DraftMoment = { year: number; onClock: number; made: number } | null;

// ---------------------------------------------------------------------------------
// Stat lines in the league's own categories (H2H 6x6; owner, 2026-12-30).

type Stat = Record<string, unknown>;
type Split = { season?: string; stat?: Stat; team?: { name?: string }; sport?: { abbreviation?: string } };
type StatGroup = { type?: { displayName?: string }; group?: { displayName?: string }; splits?: Split[] };

const PITCHER = new Set(['P', 'SP', 'RP']);
const val = (s: Stat, k: string) => (s[k] === undefined || s[k] === null || s[k] === '' ? null : String(s[k]));

export function hittingText(s: Stat): string | null {
  if (val(s, 'avg') === null) return null;
  const parts = [`${val(s, 'gamesPlayed') ?? '?'} G`, `${val(s, 'plateAppearances') ?? '?'} PA`];
  for (const [k, label] of [
    ['avg', 'AVG'],
    ['runs', 'R'],
    ['homeRuns', 'HR'],
    ['rbi', 'RBI'],
    ['stolenBases', 'SB'],
    ['ops', 'OPS'],
  ])
    parts.push(`${val(s, k) ?? '?'} ${label}`);
  return parts.join(', ');
}

export function pitchingText(s: Stat): string | null {
  if (val(s, 'inningsPitched') === null) return null;
  const starts = val(s, 'gamesStarted');
  const parts = [`${val(s, 'gamesPlayed') ?? '?'} G${starts && starts !== '0' ? ` (${starts} GS)` : ''}`, `${val(s, 'inningsPitched')} IP`];
  for (const [k, label] of [
    ['wins', 'W'],
    ['strikeOuts', 'K'],
    ['era', 'ERA'],
    ['whip', 'WHIP'],
    ['strikeoutWalkRatio', 'K/BB'],
    ['saves', 'SV'],
  ])
    parts.push(`${val(s, k) ?? '?'} ${label}`);
  return parts.join(', ');
}

const lineFor = (group: string, s: Stat) => (group === 'pitching' ? pitchingText(s) : hittingText(s));

/** A season's total: the split without a team (MLB lists the total first for a traded player), else the only one. */
function seasonTotals(splits: Split[]): Map<string, Split> {
  const bySeason = new Map<string, Split>();
  for (const sp of splits) {
    if (!sp.season || !sp.stat) continue;
    const have = bySeason.get(sp.season);
    if (!have || (have.team && !sp.team)) bySeason.set(sp.season, sp);
  }
  return bySeason;
}

/** Which stat groups describe this player: pitchers pitch; everyone else hits (two-way players get both). */
function groupsFor(position: string | null, stats: StatGroup[]): string[] {
  const has = (g: string) => stats.some((s) => s.group?.displayName === g && (s.splits?.length ?? 0) > 0);
  const groups = PITCHER.has(position ?? '') ? ['pitching'] : ['hitting'];
  if (
    position === 'TWP' ||
    (has('hitting') &&
      has('pitching') &&
      !PITCHER.has(position ?? '') &&
      stats.some((s) => s.group?.displayName === 'pitching' && s.type?.displayName === 'career' && Number(s.splits?.[0]?.stat?.inningsPitched ?? 0) >= 20))
  )
    groups.push('pitching');
  return groups;
}

/** MLB lines: the last two seasons and the career total. */
export function mlbFacts(key: string, position: string | null, raw: unknown): Fact[] {
  const stats = ((raw as { stats?: StatGroup[] } | null)?.stats ?? []).filter(Boolean);
  const facts: Fact[] = [];
  for (const group of groupsFor(position, stats)) {
    const tag = groupsFor(position, stats).length > 1 ? `.${group}` : '';
    const yearly = stats.find((s) => s.type?.displayName === 'yearByYear' && s.group?.displayName === group);
    const seasons = [...seasonTotals((yearly?.splits ?? []).filter((sp) => !sp.sport || sp.sport.abbreviation === 'MLB'))].sort((a, b) => Number(b[0]) - Number(a[0]));
    seasons.slice(0, 2).forEach(([year, sp], i) => {
      const text = lineFor(group, sp.stat!);
      if (text) facts.push({ id: `${key}.${i === 0 ? 'mlb' : 'mlbPrev'}${tag}`, text: `${year} MLB ${group}: ${text}` });
    });
    const career = stats.find((s) => s.type?.displayName === 'career' && s.group?.displayName === group)?.splits?.[0]?.stat;
    const careerText = career && lineFor(group, career);
    if (careerText && seasons.length > 1) facts.push({ id: `${key}.career${tag}`, text: `MLB career ${group}: ${careerText}` });
  }
  return facts;
}

/** The last season with a real MLB workload (150 PA or 40 IP), or 0. Minor-league games before it are old news, and after it are rehab stints only if he stayed up. */
export function lastMlbSeason(raw: unknown): number {
  const stats = (raw as { stats?: StatGroup[] } | null)?.stats ?? [];
  let last = 0;
  for (const s of stats.filter((g) => g.type?.displayName === 'yearByYear')) {
    for (const sp of s.splits ?? []) {
      if (sp.sport && sp.sport.abbreviation !== 'MLB') continue;
      if (Number(sp.stat?.plateAppearances ?? 0) >= 150 || parseFloat(String(sp.stat?.inningsPitched ?? 0)) >= 40) last = Math.max(last, Number(sp.season));
    }
  }
  return last;
}

/** Minor-league lines, by level, for the two most recent seasons after his last full MLB season (none for an established major leaguer). */
export function minorsFacts(key: string, position: string | null, minors: StatGroup[] | null, afterSeason = 0): Fact[] {
  if (!minors) return [];
  const facts: Fact[] = [];
  const groups = PITCHER.has(position ?? '') ? ['pitching'] : ['hitting'];
  for (const group of groups) {
    const splits = minors.find((s) => s.group?.displayName === group)?.splits ?? [];
    const years = [...new Set(splits.map((s) => s.season).filter((y): y is string => Boolean(y) && Number(y) > afterSeason))].sort().reverse().slice(0, 2);
    for (const year of years) {
      const rows = splits
        .filter((s) => s.season === year && s.sport?.abbreviation && s.sport.abbreviation !== 'Minors' && s.stat)
        .map((s) => `${s.sport!.abbreviation}: ${lineFor(group, s.stat!)}`)
        .filter((r) => !r.endsWith('null'));
      if (rows.length) facts.push({ id: `${key}.minors${year}`, text: `${year} minor leagues (${group}), by level: ${rows.join('; ')}` });
    }
  }
  return facts;
}

// ---------------------------------------------------------------------------------
// Players, picks, teams.

export type PlayerInput = {
  key: string;
  name: string;
  from: string;
  to: string;
  age: number | null;
  position: string | null;
  level: string | null;
  status: string;
  mlbTeam: string | null;
  raw: unknown;
  minors: StatGroup[] | null;
  prospect: { year: number; rank: number; eta: string | null; scouting: unknown } | null;
};

const TOOLS = ['hit', 'power', 'run', 'arm', 'field', 'fastball', 'curveball', 'slider', 'changeup', 'cutter', 'splitter', 'control', 'overall'];

function prospectFacts(key: string, p: PlayerInput['prospect']): Fact[] {
  if (!p) return [];
  const scouting = (p.scouting ?? {}) as Record<string, unknown>;
  // Keys from MLB Pipeline's page sometimes carry a stray "&nbsp;".
  const grades = TOOLS.map((t) => [t, scouting[t] ?? scouting[`&nbsp;${t}`]] as const).filter(([, g]) => typeof g === 'number');
  const facts: Fact[] = [
    {
      id: `${key}.prospect`,
      text: `MLB Pipeline Top 100 (${p.year}): #${p.rank}${p.eta ? `, ETA ${p.eta}` : ''}${grades.length ? `. Tool grades (20–80 scale): ${grades.map(([t, g]) => `${t} ${g}`).join(', ')}` : ''}.`,
    },
  ];
  const report = typeof scouting.report === 'string' ? scouting.report.replace(/\s+/g, ' ').trim() : '';
  if (report) facts.push({ id: `${key}.report`, text: `Scouting report: ${report.length > 900 ? `${report.slice(0, 900)}…` : report}` });
  return facts;
}

export function playerAsset(p: PlayerInput): ContextAsset {
  const where = [p.level ? `${p.level} level on his FFBL roster` : 'no FFBL level', p.status !== 'ACTIVE' ? statusText(p.status) : null].filter(Boolean).join(', ');
  const bio = [p.age !== null ? `Age ${p.age}` : 'Age unknown', p.position ?? 'position unknown', where, p.mlbTeam ? `real team: ${p.mlbTeam}` : null].filter(Boolean).join('. ');
  return {
    key: p.key,
    kind: 'PLAYER',
    name: p.name,
    from: p.from,
    to: p.to,
    facts: [
      { id: `${p.key}.bio`, text: `${bio}.` },
      ...mlbFacts(p.key, p.position, p.raw),
      ...minorsFacts(p.key, p.position, p.minors, lastMlbSeason(p.raw)),
      ...prospectFacts(p.key, p.prospect),
    ],
  };
}

export type PickInput = {
  key: string;
  name: string;
  from: string;
  to: string;
  year: number;
  round: number;
  spot: { overall: number; estimated: boolean } | null;
  draftYear: number;
  teamCount: number;
};

export function pickAsset(k: PickInput): ContextAsset {
  const away = k.year - k.draftYear;
  const slot = k.spot
    ? k.spot.estimated
      ? `Estimated pick #${k.spot.overall} overall (round ${k.round} of the ${k.year} draft), from the original team's standings; the lottery can still move it.`
      : `Pick #${k.spot.overall} overall (round ${k.round} of the ${k.year} draft), set by the draft order.`
    : `Round ${k.round} of the ${k.year} draft; where it falls in the round isn't known yet (${k.teamCount} teams, so anywhere from pick #${(k.round - 1) * k.teamCount + 1} to #${k.round * k.teamCount}).`;
  const when =
    away <= 0 ? `The ${k.year} draft is the next one.` : `The ${k.year} draft is ${away} draft${away === 1 ? '' : 's'} after the next one (${k.draftYear}), so it is less certain.`;
  return {
    key: k.key,
    kind: 'PICK',
    name: k.name,
    from: k.from,
    to: k.to,
    facts: [
      { id: `${k.key}.slot`, text: slot },
      { id: `${k.key}.when`, text: when },
    ],
  };
}

export type TeamInput = {
  key: string;
  name: string;
  receives: string[];
  sends: string[];
  standing: { year: number; rank: number; teamCount: number; final: boolean; wins: number; losses: number; ties: number } | null;
  depth: { position: string; players: DepthPlayer[] }[];
};

/** A player already on a team at a position in the trade: what the team has there besides the trade. */
export type DepthPlayer = { name: string; level: string | null; age: number | null; status: string; rank: { year: number; rank: number } | null };

const DEPTH_SHOWN = 6;
const LEVEL_ORDER = ['MLB', 'AAA', 'AA', 'A'];

function depthPlayer(p: DepthPlayer): string {
  const bits = [
    p.level ?? 'no level',
    p.age === null ? null : `age ${p.age}`,
    p.status !== 'ACTIVE' ? statusText(p.status) : null,
    p.rank ? `${p.rank.year} Top 100 #${p.rank.rank}` : null,
  ];
  return `${p.name} (${bits.filter(Boolean).join(', ')})`;
}

function depthText(position: string, players: DepthPlayer[]): string {
  if (players.length === 0) return `${position}: nobody`;
  const level = (p: DepthPlayer) => (p.level && LEVEL_ORDER.includes(p.level) ? LEVEL_ORDER.indexOf(p.level) : LEVEL_ORDER.length);
  const sorted = [...players].sort((a, b) => level(a) - level(b) || (a.rank?.rank ?? 999) - (b.rank?.rank ?? 999));
  const more = sorted.length - DEPTH_SHOWN;
  return `${position}: ${sorted.slice(0, DEPTH_SHOWN).map(depthPlayer).join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

export function team(t: TeamInput): ContextTeam {
  const facts: Fact[] = [];
  if (t.standing) {
    const s = t.standing;
    facts.push({
      id: `${t.key}.standing`,
      text: `${s.year} ${s.final ? 'final' : 'regular-season'} standing: ${ordinal(s.rank)} of ${s.teamCount}; category record ${s.wins}-${s.losses}${s.ties ? `-${s.ties}` : ''} (W-L${s.ties ? '-T' : ''}, each H2H category counts).`,
    });
  }
  if (t.depth.length > 0) {
    facts.push({ id: `${t.key}.depth`, text: `Other players at the trade's positions, after the trade. ${t.depth.map((d) => depthText(d.position, d.players)).join('. ')}.` });
  }
  return { key: t.key, name: t.name, receives: t.receives, sends: t.sends, facts };
}

// ---------------------------------------------------------------------------------

export function seasonNote(league: { phase: string; activeSeason: number; draftYear: number; tradeDeadline: Date | null }, asOf: string, draft: DraftMoment = null): string {
  if (draft) {
    const when =
      draft.made === 0
        ? `It's draft day: the ${draft.year} draft is open and about to start. This trade was made on draft day.`
        : `It's draft night: the ${draft.year} draft is live, with ${draft.made} ${draft.made === 1 ? 'pick' : 'picks'} made and pick #${draft.onClock} on the clock. This trade was made mid-draft.`;
    return `${when} The ${draft.year} draft comes before the ${league.activeSeason} season, so "this season" means ${league.activeSeason}.`;
  }
  if (league.phase === 'REGULAR_SEASON') {
    const deadline = league.tradeDeadline ? ` The trade deadline is ${league.tradeDeadline.toISOString().slice(0, 10)}.` : '';
    return `The ${league.activeSeason} regular season is under way.${deadline} The next draft is ${league.activeSeason + 1}.`;
  }
  return `It's the offseason before the ${league.activeSeason} season (today is ${asOf}). The ${league.draftYear} draft comes before that season starts, so "this season" means ${league.activeSeason}.`;
}

/** Every fact in the context, by id. */
export function factIndex(ctx: TradeContext): Map<string, string> {
  return new Map([...ctx.teams.flatMap((t) => t.facts), ...ctx.assets.flatMap((a) => a.facts)].map((f) => [f.id, f.text]));
}

/** The context as the prompts see it. */
export function renderContext(ctx: TradeContext): string {
  const lines = [`TODAY: ${ctx.asOf}. ${ctx.seasonNote}`, '', 'TEAMS IN THE TRADE'];
  for (const t of ctx.teams) {
    lines.push(`[${t.key}] ${t.name}: receives ${t.receives.join(', ') || 'nothing'}; sends ${t.sends.join(', ') || 'nothing'}`);
    for (const f of t.facts) lines.push(`  ${f.id}: ${f.text}`);
  }
  lines.push('', 'ASSETS');
  for (const a of ctx.assets) {
    lines.push(`[${a.key}] ${a.name} (${a.kind === 'PICK' ? 'draft pick' : 'player'}), from ${a.from} to ${a.to}`);
    for (const f of a.facts) lines.push(`  ${f.id}: ${f.text}`);
  }
  return lines.join('\n');
}
