import { describe, expect, it } from 'vitest';
import { checkDemotionRules, type MoveRecord } from './demotions';

const SEASON_START = new Date('2026-03-26T00:00:00Z');
const day = (n: number) => new Date(SEASON_START.getTime() + n * 24 * 60 * 60 * 1000);

const demote = (at: Date, teamId = 't1'): MoveRecord => ({ type: 'DEMOTE', teamId, fromLevel: 'MLB', toLevel: 'AAA', at });
const arrive = (type: 'ADD' | 'TRADE' | 'DRAFT', at: Date, teamId = 't1'): MoveRecord => ({ type, teamId, fromLevel: null, toLevel: 'MLB', at });

const DEMOTION = { teamId: 't1', fromLevel: 'MLB', toLevel: 'AAA' };
const RETURN = { teamId: 't1', fromLevel: 'AAA', toLevel: 'MLB' };

describe('demotion limit (5 per season)', () => {
  it('allows the 5th demotion', () => {
    const history = [1, 15, 30, 45].map((n) => demote(day(n)));
    expect(checkDemotionRules(history, DEMOTION, day(60), SEASON_START).ok).toBe(true);
  });

  it('refuses the 6th demotion', () => {
    const history = [1, 15, 30, 45, 60].map((n) => demote(day(n)));
    expect(checkDemotionRules(history, DEMOTION, day(75), SEASON_START).ok).toBe(false);
  });

  it("doesn't count last season's demotions", () => {
    const lastSeason = [-200, -190, -180, -170, -160].map((n) => demote(day(n)));
    expect(checkDemotionRules(lastSeason, DEMOTION, day(5), SEASON_START).ok).toBe(true);
  });
});

describe('10-day rule', () => {
  it('blocks a return to MLB 9 days after the demotion', () => {
    expect(checkDemotionRules([demote(day(1))], RETURN, day(10), SEASON_START).ok).toBe(false);
  });

  it('allows a return to MLB 10 days after the demotion', () => {
    expect(checkDemotionRules([demote(day(1))], RETURN, day(11), SEASON_START).ok).toBe(true);
  });

  it('ignores minor-league moves that are not returns to MLB', () => {
    const toAA = { teamId: 't1', fromLevel: 'AAA', toLevel: 'AA' };
    expect(checkDemotionRules([demote(day(1))], toAA, day(2), SEASON_START).ok).toBe(true);
  });
});

describe('a trade resets both counts', () => {
  it('a player traded away and back starts again at zero demotions', () => {
    const history = [
      ...[1, 15, 30, 45, 60].map((n) => demote(day(n))),
      arrive('TRADE', day(70), 't2'),
      arrive('TRADE', day(80), 't1'),
    ];
    expect(checkDemotionRules(history, DEMOTION, day(85), SEASON_START).ok).toBe(true);
  });

  it('the new team can promote immediately after the old team demoted him', () => {
    const history = [demote(day(1), 't1'), arrive('TRADE', day(3), 't2')];
    const newTeamReturn = { teamId: 't2', fromLevel: 'AAA', toLevel: 'MLB' };
    expect(checkDemotionRules(history, newTeamReturn, day(4), SEASON_START).ok).toBe(true);
  });

  it("placing an incoming player in the minors doesn't count as a demotion", () => {
    const history = [arrive('DRAFT', day(1)), { type: 'PLACE', teamId: 't1', fromLevel: null, toLevel: 'AAA', at: day(2) }];
    const fourMore = [10, 20, 30, 40].map((n) => demote(day(n)));
    expect(checkDemotionRules([...history, ...fourMore], DEMOTION, day(50), SEASON_START).ok).toBe(true);
  });
});
