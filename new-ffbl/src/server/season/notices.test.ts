import { describe, expect, it } from 'vitest';
import { overCapNotice, overLimitNotice } from './notices';

describe('overCapNotice', () => {
  it('asks the team to fix it before compliance', () => {
    expect(overCapNotice({ teamName: 'Bridge Four', count: 43, cap: 40, afterCompliance: false })).toEqual({
      heading: 'Roster over the cap',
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

describe('overLimitNotice', () => {
  it('names every limit the team is over', () => {
    expect(overLimitNotice({ teamName: 'Bridge Four', problems: ['MLB is over its limit (27/25).', 'IL is over its limit (6/5).'] })).toEqual({
      heading: 'Roster over a limit',
      subject: 'Bridge Four is over a roster limit',
      problem: 'Bridge Four: MLB is over its limit (27/25). IL is over its limit (6/5).',
      action: 'Move players out of the full levels or lists, or drop them. Until then nothing can move into them, and a trade must leave the roster within its limits.',
    });
  });
});
