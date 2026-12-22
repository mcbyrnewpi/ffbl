// One season stat line for a player, as the trade builder shows it:
// "2026 · .284 AVG · 12 HR · .812 OPS" or "2026 · 3.41 ERA · 142.1 IP · 151 K".
// Takes the season splits as stored from the MLB Stats API (the season total comes first
// when a player was traded mid-season), already pulled out of the stored profile.
const PITCHER_POSITIONS = new Set(['P', 'SP', 'RP']);

type Split = { season?: unknown; stat?: Record<string, unknown> };

// A split counts only with its season, so a line never reads "undefined · …".
const asSplit = (value: unknown): Split | null => (value && typeof value === 'object' && (value as Split).season ? (value as Split) : null);
const has = (stat: Record<string, unknown> | undefined, keys: string[]) => Boolean(stat) && keys.every((k) => stat![k] !== undefined && stat![k] !== null);

function hittingLine(split: Split | null): string | null {
  if (!split || !has(split.stat, ['avg', 'homeRuns', 'ops'])) return null;
  const s = split.stat!;
  return `${split.season} · ${s.avg} AVG · ${s.homeRuns} HR · ${s.ops} OPS`;
}

function pitchingLine(split: Split | null): string | null {
  if (!split || !has(split.stat, ['era', 'inningsPitched', 'strikeOuts'])) return null;
  const s = split.stat!;
  return `${split.season} · ${s.era} ERA · ${s.inningsPitched} IP · ${s.strikeOuts} K`;
}

export function statLine(input: { position: string | null; hitting: unknown; pitching: unknown }): string | null {
  const hit = hittingLine(asSplit(input.hitting));
  const pitch = pitchingLine(asSplit(input.pitching));
  return PITCHER_POSITIONS.has(input.position ?? '') ? (pitch ?? hit) : (hit ?? pitch);
}
