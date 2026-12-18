import { describe, expect, it } from 'vitest';
import { ageOn, careerStatsFromMlbRaw, eligibilityFactsFromPlayer, parseInningsPitched, teamKind } from './stats';

const d = (iso: string) => new Date(`${iso}T00:00:00Z`); // how birthdates are stored
const midday = (iso: string) => new Date(`${iso}T16:00:00Z`); // noon Eastern (EDT), well inside the day

describe('ageOn', () => {
  it('is one year younger the day before the birthday', () => {
    expect(ageOn(d('2001-06-15'), midday('2026-06-14'))).toBe(24);
  });

  it('turns over on the birthday', () => {
    expect(ageOn(d('2001-06-15'), midday('2026-06-15'))).toBe(25);
  });

  it('treats a leap-day birthday as reached on 1 March in other years', () => {
    expect(ageOn(d('2004-02-29'), midday('2026-02-28'))).toBe(21);
    expect(ageOn(d('2004-02-29'), midday('2026-03-01'))).toBe(22);
  });

  it('uses the Eastern date, so the birthday does not arrive at 8pm the evening before', () => {
    // 11:30pm EDT on 14 June is already 15 June in UTC.
    expect(ageOn(d('2001-06-15'), new Date('2026-06-14T23:30:00-04:00'))).toBe(24);
    expect(ageOn(d('2001-06-15'), new Date('2026-06-15T00:30:00-04:00'))).toBe(25);
  });

  it('uses the Eastern date in winter (EST) too', () => {
    expect(ageOn(d('2001-12-20'), new Date('2026-12-19T23:30:00-05:00'))).toBe(24);
    expect(ageOn(d('2001-12-20'), new Date('2026-12-20T00:30:00-05:00'))).toBe(25);
  });
});

describe('parseInningsPitched', () => {
  it('reads .1 and .2 as thirds of an inning', () => {
    expect(parseInningsPitched('50.1')).toBeCloseTo(50.333, 3);
    expect(parseInningsPitched('50.2')).toBeCloseTo(50.667, 3);
  });

  it('treats missing values as zero', () => {
    expect(parseInningsPitched(undefined)).toBe(0);
    expect(parseInningsPitched('')).toBe(0);
  });
});

describe('careerStatsFromMlbRaw', () => {
  it('derives relief appearances from games minus starts', () => {
    const raw = {
      stats: [
        { type: { displayName: 'career' }, group: { displayName: 'pitching' }, splits: [{ stat: { gamesPlayed: 60, gamesStarted: 20, inningsPitched: '180.2' } }] },
      ],
    };
    const career = careerStatsFromMlbRaw(raw);
    expect(career.reliefAppearances).toBe(40);
    expect(career.inningsPitched).toBeCloseTo(180.667, 3);
    expect(career.hasMlbExperience).toBe(true);
  });

  it('returns zeros for a player with no MLB data', () => {
    expect(careerStatsFromMlbRaw(null)).toEqual({
      atBats: 0,
      inningsPitched: 0,
      pitchingGames: 0,
      gamesStarted: 0,
      reliefAppearances: 0,
      hasMlbExperience: false,
    });
  });
});

describe('teamKind', () => {
  it('sorts MLB clubs, affiliates and everything else', () => {
    expect(teamKind(147)).toBe('MLB'); // Yankees
    expect(teamKind(102)).toBe('AFFILIATE'); // Round Rock Express
    expect(teamKind(670)).toBe('OTHER'); // Gigantes del Cibao, Dominican winter league
  });
});

describe('eligibilityFactsFromPlayer', () => {
  it('flags a player who has never been linked or synced', () => {
    const facts = eligibilityFactsFromPlayer({ mlbId: null, birthdate: d('2004-01-01'), mlbRawData: null });
    expect(facts.hasMlbId).toBe(false);
    expect(facts.hasMlbData).toBe(false);
    expect(facts.currentTeam).toBeNull();
  });

  it('keeps the current team name for failure messages', () => {
    const facts = eligibilityFactsFromPlayer({ mlbRawData: { currentTeam: { id: 670, name: 'Gigantes del Cibao' } } });
    expect(facts.currentTeam).toEqual({ id: 670, name: 'Gigantes del Cibao', kind: 'OTHER' });
  });
});
