import { describe, expect, it } from 'vitest';
import { complianceReport, overCapNotice, type CompliancePlayer } from './compliance';

const players = (n: number, status = 'ACTIVE'): CompliancePlayer[] => Array.from({ length: n }, (_, i) => ({ id: `${status}-${i}`, name: `P${i}`, status }));

describe('complianceReport', () => {
  it('counts every player but the retired, whatever his level or list', () => {
    const team = { id: 't', name: 'Bridge Four', players: [...players(38), ...players(2, 'IL'), ...players(1, 'NA'), ...players(1, 'RETIRED')], hallOfFameIds: [] };
    const [row] = complianceReport([team], 40);
    expect(row).toMatchObject({ count: 41, over: 1 });
  });

  it('is legal at exactly the cap', () => {
    const [row] = complianceReport([{ id: 't', name: 'A', players: players(40), hallOfFameIds: [] }], 40);
    expect(row.over).toBe(0);
  });

  it("leaves out the team's own Hall of Famers", () => {
    const team = { id: 't', name: 'A', players: players(41), hallOfFameIds: ['ACTIVE-0'] };
    expect(complianceReport([team], 40)[0]).toMatchObject({ count: 40, over: 0 });
  });

  it('lists retired players still on the roster, but not retired Hall of Famers', () => {
    const team = {
      id: 't',
      name: 'Undead Rabbits',
      players: [
        { id: 'w', name: 'Jayson Werth', status: 'RETIRED' },
        { id: 'h', name: 'Old Legend', status: 'RETIRED' },
      ],
      hallOfFameIds: ['h'],
    };
    expect(complianceReport([team], 40)[0].retiredRostered).toEqual(['Jayson Werth']);
  });

  it('puts the teams furthest over first, then by name', () => {
    const rows = complianceReport(
      [
        { id: '1', name: 'Zeta', players: players(40), hallOfFameIds: [] },
        { id: '2', name: 'Alpha', players: players(40), hallOfFameIds: [] },
        { id: '3', name: 'Mid', players: players(43), hallOfFameIds: [] },
      ],
      40,
    );
    expect(rows.map((r) => r.teamName)).toEqual(['Mid', 'Alpha', 'Zeta']);
  });
});

describe('overCapNotice', () => {
  it('asks the team to fix it before compliance', () => {
    expect(overCapNotice({ teamName: 'Bridge Four', count: 43, cap: 40, afterCompliance: false })).toEqual({
      subject: 'Bridge Four is over the 40-player roster cap',
      problem: 'Bridge Four has 43 players, 3 over the offseason cap of 40.',
      action: 'Drop or trade 3 players before the compliance date.',
    });
  });

  it('reminds the team once the compliance date has passed', () => {
    expect(overCapNotice({ teamName: 'Bridge Four', count: 41, cap: 40, afterCompliance: true }).action).toBe(
      'The compliance date has passed. Drop or trade 1 player to get to 40 or fewer.',
    );
  });
});
