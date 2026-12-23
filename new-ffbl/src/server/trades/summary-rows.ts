// One row of the trade page's team cards, in the shape the builder's AssetRow draws: the same
// facts (position, level, age, rank, one season stat line) on both screens. Built on the
// server so the page doesn't send each player's stored MLB profile to the browser.
import type { AssetRowData } from '@/components/trades/builder/AssetRow';
import { ageOn } from '@/server/roster/stats';
import { statLine } from '@/lib/stat-line';

type SummaryPlayer = {
  firstName: string;
  lastName: string;
  level: string | null;
  status: string;
  birthdate: Date | null;
  prospectRank: number | null;
  prospectEta: string | null;
  positions: { abbrev: string }[];
  mlbRawData: unknown;
};

type MlbProfile = {
  primaryPosition?: { abbreviation?: string };
  stats?: { type?: { displayName?: string }; group?: { displayName?: string }; splits?: unknown[] }[];
};

// The season split for a stat group, as builder-data's SEASON path picks it.
const seasonSplit = (raw: MlbProfile | null, group: string) => raw?.stats?.find((s) => s.type?.displayName === 'season' && s.group?.displayName === group)?.splits?.[0] ?? null;

export function summaryRow(
  asset: { id: string; player: SummaryPlayer | null; draftPick: { round: number; year: number } | null; pickNameSnapshot: string | null },
  now: Date,
): AssetRowData {
  const p = asset.player;
  if (!p) {
    const k = asset.draftPick;
    return { kind: 'PICK', id: asset.id, name: asset.pickNameSnapshot || 'Draft pick', detail: k ? `Round ${k.round} · ${k.year} draft` : 'Draft pick' };
  }
  const raw = (p.mlbRawData ?? null) as MlbProfile | null;
  const position = p.positions[0]?.abbrev ?? raw?.primaryPosition?.abbreviation ?? null;
  return {
    kind: 'PLAYER',
    id: asset.id,
    name: `${p.firstName} ${p.lastName}`,
    position,
    level: p.level,
    status: p.status,
    age: p.birthdate ? ageOn(p.birthdate, now) : null,
    line: raw ? statLine({ position, hitting: seasonSplit(raw, 'hitting'), pitching: seasonSplit(raw, 'pitching') }) : null,
    rank: p.prospectRank,
    eta: p.prospectEta,
  };
}
