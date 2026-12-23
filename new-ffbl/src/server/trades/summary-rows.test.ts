import { describe, expect, it } from 'vitest';
import { summaryRow } from './summary-rows';

const NOW = new Date('2027-01-10T12:00:00Z');
const season = (group: string, stat: Record<string, unknown>) => ({ type: { displayName: 'season' }, group: { displayName: group }, splits: [{ season: '2026', stat }] });
const player = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  firstName: 'Cj',
  lastName: 'Abrams',
  level: 'MLB',
  status: 'ACTIVE',
  birthdate: new Date('2000-10-03T00:00:00Z'),
  prospectRank: null,
  prospectEta: null,
  positions: [{ abbrev: 'SS' }],
  mlbRawData: { primaryPosition: { abbreviation: 'SS' }, stats: [season('hitting', { avg: '.261', homeRuns: 33, ops: '.833' })] },
  ...over,
});

describe('summaryRow', () => {
  it('gives a player the same facts as the builder list', () => {
    expect(summaryRow({ id: 'a1', player: player(), draftPick: null, pickNameSnapshot: null }, NOW)).toEqual({
      kind: 'PLAYER',
      id: 'a1',
      name: 'Cj Abrams',
      position: 'SS',
      level: 'MLB',
      status: 'ACTIVE',
      age: 26,
      line: '2026 · .261 AVG · 33 HR · .833 OPS',
      rank: null,
      eta: null,
    });
  });

  it('uses the league position when the player has no MLB profile, and shows no team', () => {
    const row = summaryRow({ id: 'a1', player: player({ positions: [{ abbrev: 'SP' }], mlbRawData: null, level: 'AA', birthdate: null }), draftPick: null, pickNameSnapshot: null }, NOW);
    expect(row).toMatchObject({ position: 'SP', level: 'AA', age: null, line: null });
  });

  it('falls back to the MLB position, then to none', () => {
    expect(summaryRow({ id: 'a1', player: player({ positions: [] }), draftPick: null, pickNameSnapshot: null }, NOW)).toMatchObject({ position: 'SS' });
    expect(summaryRow({ id: 'a1', player: player({ positions: [], mlbRawData: {} }), draftPick: null, pickNameSnapshot: null }, NOW)).toMatchObject({ position: null });
  });

  it('names a pick by its snapshot, with its round and year', () => {
    expect(summaryRow({ id: 'a2', player: null, draftPick: { round: 3, year: 2028 }, pickNameSnapshot: "Bullet Club's 2028 3rd" }, NOW)).toEqual({
      kind: 'PICK',
      id: 'a2',
      name: "Bullet Club's 2028 3rd",
      detail: 'Round 3 · 2028 draft',
    });
    expect(summaryRow({ id: 'a3', player: null, draftPick: null, pickNameSnapshot: null }, NOW)).toMatchObject({ name: 'Draft pick', detail: 'Draft pick' });
  });
});
