import { describe, expect, it } from 'vitest';
import { checkLevelEligibility, levelOptions } from './eligibility';
import type { CareerStats, CurrentTeam, EligibilityFacts } from './stats';

const ASOF = new Date('2026-04-01T16:00:00Z'); // noon Eastern

/** A player who turns `age` on or before ASOF. */
const bornForAge = (age: number) => new Date(Date.UTC(2026 - age, 0, 1));

const career = (c: Partial<CareerStats> = {}): CareerStats => {
  const pitchingGames = c.pitchingGames ?? 0;
  const gamesStarted = c.gamesStarted ?? 0;
  return {
    atBats: 0,
    inningsPitched: 0,
    pitchingGames,
    gamesStarted,
    reliefAppearances: pitchingGames - gamesStarted,
    hasMlbExperience: (c.atBats ?? 0) > 0 || pitchingGames > 0,
    ...c,
  };
};

const YANKEES: CurrentTeam = { id: 147, name: 'New York Yankees', kind: 'MLB' };
const AFFILIATE: CurrentTeam = { id: 531, name: 'Scranton/Wilkes-Barre RailRiders', kind: 'AFFILIATE' };
const WINTER: CurrentTeam = { id: 670, name: 'Gigantes del Cibao', kind: 'OTHER' };

const player = (age: number, c: Partial<CareerStats> = {}, extra: Partial<EligibilityFacts> = {}): EligibilityFacts => ({
  hasMlbId: true,
  hasMlbData: true,
  birthdate: bornForAge(age),
  currentTeam: YANKEES,
  onRehabAssignment: false,
  career: career(c),
  ...extra,
});

const reason = (facts: EligibilityFacts, level: string) => {
  const result = checkLevelEligibility(facts, level, ASOF);
  return result.ok ? null : result.reason;
};

const ok = (facts: EligibilityFacts, level: string) => checkLevelEligibility(facts, level, ASOF).ok;

describe('MLB', () => {
  it('has no eligibility rules', () => {
    expect(ok(player(40, { atBats: 9000 }), 'MLB')).toBe(true);
  });
});

describe('Single-A', () => {
  it('allows age 22', () => expect(ok(player(22), 'A')).toBe(true));
  it('blocks age 23', () => expect(ok(player(23), 'A')).toBe(false));
  it('blocks any MLB experience', () => expect(ok(player(21, { atBats: 1 }), 'A')).toBe(false));
});

describe('Double-A', () => {
  it('allows age 24', () => expect(ok(player(24), 'AA')).toBe(true));
  it('blocks age 25', () => expect(ok(player(25), 'AA')).toBe(false));
  it('allows 650 career at-bats', () => expect(ok(player(23, { atBats: 650 }), 'AA')).toBe(true));
  it('blocks 651 career at-bats', () => expect(ok(player(23, { atBats: 651 }), 'AA')).toBe(false));
});

describe('Triple-A age cap and its exceptions', () => {
  it('allows age 25', () => expect(ok(player(25, { atBats: 500 }), 'AAA')).toBe(true));
  it('blocks a 26-year-old hitter with 130+ at-bats', () => expect(ok(player(26, { atBats: 130 }), 'AAA')).toBe(false));
  it('excepts a 26-year-old hitter under 130 at-bats', () => expect(ok(player(26, { atBats: 129 }), 'AAA')).toBe(true));
  it('excepts a 27-year-old pitcher under 50 innings', () =>
    expect(ok(player(27, { inningsPitched: 49, pitchingGames: 20 }), 'AAA')).toBe(true));
  it('blocks a 27-year-old pitcher with 50+ innings', () =>
    expect(ok(player(27, { inningsPitched: 50, pitchingGames: 20 }), 'AAA')).toBe(false));
  it('excepts any age when on an affiliated minor league team', () =>
    expect(ok(player(31, { atBats: 400 }, { currentTeam: AFFILIATE }), 'AAA')).toBe(true));
});

describe('Triple-A experience limits', () => {
  it('blocks 651 career at-bats', () => expect(ok(player(25, { atBats: 651 }), 'AAA')).toBe(false));
  it('blocks more than 250 innings', () =>
    expect(ok(player(25, { inningsPitched: 250.1, pitchingGames: 45, gamesStarted: 45 }), 'AAA')).toBe(false));
  it('allows a starter with 240 innings and few relief outings', () =>
    expect(ok(player(25, { inningsPitched: 240, pitchingGames: 50, gamesStarted: 40 }), 'AAA')).toBe(true));
  it('allows exactly 85 relief appearances under 250 innings', () =>
    expect(ok(player(25, { inningsPitched: 90, pitchingGames: 85 }), 'AAA')).toBe(true));
  it('blocks 86 relief appearances under 250 innings', () =>
    expect(ok(player(25, { inningsPitched: 90, pitchingGames: 86 }), 'AAA')).toBe(false));
  it('waives the experience limits on an affiliated minor league team', () =>
    expect(ok(player(25, { atBats: 900 }, { currentTeam: AFFILIATE }), 'AAA')).toBe(true));
  it('blocks a player with no MLB organization', () =>
    expect(ok(player(20, {}, { currentTeam: null }), 'AAA')).toBe(false));
});

describe('all minor levels', () => {
  it('blocks a player on a rehab assignment at every level', () => {
    const rehab = player(21, {}, { onRehabAssignment: true });
    expect(['AAA', 'AA', 'A'].map((level) => ok(rehab, level))).toEqual([false, false, false]);
  });

  it('blocks a player not linked to an MLB profile, and says to link him', () => {
    const unlinked = player(20, {}, { hasMlbId: false, hasMlbData: false });
    expect(['AAA', 'AA', 'A'].map((level) => ok(unlinked, level))).toEqual([false, false, false]);
    expect(reason(unlinked, 'A')).toMatch(/Link the player first/);
  });

  it('blocks a linked player with no MLB data instead of reading his stats as zero, and says to sync', () => {
    const unsynced = player(20, {}, { hasMlbData: false });
    expect(['AAA', 'AA', 'A'].map((level) => ok(unsynced, level))).toEqual([false, false, false]);
    expect(reason(unsynced, 'A')).toMatch(/Sync the player/);
  });

  it('blocks a player with no birthdate', () => {
    expect(ok(player(21, {}, { birthdate: null }), 'AA')).toBe(false);
  });

  it('uses age on the transaction date, not today', () => {
    const facts = player(0, {}, { birthdate: new Date('2003-05-01T00:00:00Z') });
    expect(checkLevelEligibility(facts, 'A', new Date('2026-04-30T16:00:00Z')).ok).toBe(true); // 22
    expect(checkLevelEligibility(facts, 'A', new Date('2026-05-01T16:00:00Z')).ok).toBe(false); // 23
  });
});

describe('Triple-A failure reasons', () => {
  it('names a non-affiliate current team, since that is why the exemption was missed', () => {
    const r = reason(player(25, { atBats: 763 }, { currentTeam: WINTER }), 'AAA');
    expect(r).toMatch(/^Exceeds the Triple-A limit of 650 career MLB at-bats \(has 763\)\./);
    expect(r).toMatch(/Gigantes del Cibao isn't an MLB affiliate \(likely winter ball\)/);
  });

  it('gives the plain reason for a player on an MLB club', () => {
    const r = reason(player(25, { atBats: 763 }), 'AAA');
    expect(r).toMatch(/Not on an affiliated minor league team\.$/);
    expect(r).not.toMatch(/winter ball/);
  });

  it('explains pitching failures the same way', () => {
    const r = reason(player(25, { inningsPitched: 300, pitchingGames: 50, gamesStarted: 50 }, { currentTeam: WINTER }), 'AAA');
    expect(r).toMatch(/250 career MLB innings.*winter ball/);
  });
});

describe('levelOptions', () => {
  it('lists every level, highest first, each with whether it is allowed', () => {
    expect(levelOptions(player(20), ASOF)).toEqual([
      { level: 'MLB', ok: true },
      { level: 'AAA', ok: true },
      { level: 'AA', ok: true },
      { level: 'A', ok: true },
    ]);
  });

  it('gives the reason for each level that is not allowed', () => {
    const options = levelOptions(player(23), ASOF);
    expect(options.map((o) => o.ok)).toEqual([true, true, true, false]);
    expect(options[3]).toEqual({ level: 'A', ok: false, reason: expect.stringMatching(/Single-A age limit/) });
  });

  it('allows only MLB for an unlinked player, saying to link him first', () => {
    const options = levelOptions(player(20, {}, { hasMlbId: false, hasMlbData: false }), ASOF);
    expect(options.filter((o) => o.ok).map((o) => o.level)).toEqual(['MLB']);
    expect(options[1]).toMatchObject({ ok: false, reason: expect.stringMatching(/Link the player first/) });
  });
});
