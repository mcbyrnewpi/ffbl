import { describe, expect, it } from 'vitest';
import type { TradeContext } from './context';
import { checkVerdict, renderVerdict, type Verdict } from './verdict';

const ctx: TradeContext = {
  version: 1,
  asOf: '2026-12-31',
  seasonNote: 'The 2027 draft is next.',
  teams: [
    { key: 'T1', name: 'Bullet Club', receives: ['P2'], sends: ['P1'], facts: [{ id: 'T1.standing', text: '2026 regular-season standing: 12th of 16.' }] },
    { key: 'T2', name: 'Chinballs', receives: ['P1'], sends: ['P2'], facts: [{ id: 'T2.standing', text: '2026 regular-season standing: 5th of 16.' }] },
  ],
  assets: [
    {
      key: 'P1',
      kind: 'PLAYER',
      name: 'Pete Alonso',
      from: 'Bullet Club',
      to: 'Chinballs',
      facts: [{ id: 'P1.mlb', text: '2026 MLB hitting: 161 G, .267 AVG, 43 HR, 113 RBI, .885 OPS' }],
    },
    { key: 'P2', kind: 'PLAYER', name: 'Carson Benge', from: 'Chinballs', to: 'Bullet Club', facts: [{ id: 'P2.prospect', text: 'MLB Pipeline Top 100 (2026): #13, ETA 2026.' }] },
  ],
};

const verdict = (over: Partial<Verdict> = {}): Verdict => ({
  teams: [
    { team: 'Bullet Club', thisSeason: 'D+', longTerm: 'A', overall: 'A-', summary: 'A 12th-place team buying the future.' },
    { team: 'Chinballs', thisSeason: 'A-', longTerm: 'D+', overall: 'B-', summary: 'A contender adding a bat.' },
  ],
  thisSeasonWinner: 'Chinballs',
  longTermWinner: 'Bullet Club',
  reasons: [
    { text: 'Alonso hit 43 HR with an 0.885 OPS in 2026.', facts: ['P1.mlb'] },
    { text: 'Benge is ranked #13.', facts: ['P2.prospect'] },
    { text: 'Chinballs finished 5th; Bullet Club 12th.', facts: ['T1.standing', 'T2.standing'] },
  ],
  confidence: 'medium',
  confidenceNote: 'Clear on direction.',
  ...over,
});

describe('checkVerdict', () => {
  it('passes a verdict grounded in the facts (".885" and "0.885" are the same number)', () => {
    expect(checkVerdict(verdict(), ctx)).toEqual([]);
  });

  it('wants every team graded, and only teams in the trade', () => {
    expect(checkVerdict(verdict({ teams: [{ ...verdict().teams[0] }, { ...verdict().teams[1], team: 'Geckos' }] }), ctx)).toEqual([
      'No grades for Chinballs.',
      '"Geckos" is not a team in this trade.',
    ]);
  });

  it('wants each winner to be a team in the trade, or "Even"', () => {
    expect(checkVerdict(verdict({ thisSeasonWinner: 'Even' }), ctx)).toEqual([]);
    expect(checkVerdict(verdict({ longTermWinner: 'Bullet' }), ctx)).toEqual(['longTermWinner "Bullet" must be a team in the trade or "Even".']);
  });

  it('wants 3 to 5 reasons, each citing facts that exist', () => {
    const [a, b] = verdict().reasons;
    expect(checkVerdict(verdict({ reasons: [a, b] }), ctx)).toEqual(['Give 3 to 5 reasons, not 2.']);
    expect(checkVerdict(verdict({ reasons: [a, b, { text: 'Trust me.', facts: [] }] }), ctx)).toEqual(['Reason 3 cites no facts.']);
    expect(checkVerdict(verdict({ reasons: [a, b, { text: 'He rakes.', facts: ['P1.career'] }] }), ctx)).toEqual(["Reason 3 cites facts that don't exist: P1.career."]);
  });

  it('catches numbers that are not in the facts a reason cites', () => {
    const [a, b] = verdict().reasons;
    expect(checkVerdict(verdict({ reasons: [a, b, { text: 'Alonso hit 45 HR and Benge is #13.', facts: ['P1.mlb'] }] }), ctx)).toEqual([
      'Reason 3 uses numbers not in the facts it cites: 45, 13.',
    ]);
  });

  it('allows small counts, and checks summaries against all the facts', () => {
    const [a, b] = verdict().reasons;
    expect(checkVerdict(verdict({ reasons: [a, b, { text: 'Benge (#13) could help within 2 to 5 seasons.', facts: ['P2.prospect'] }] }), ctx)).toEqual([]);
    const teams = verdict().teams;
    expect(checkVerdict(verdict({ teams: [{ ...teams[0], summary: 'Projects for 30 homers.' }, teams[1]] }), ctx)).toEqual([
      "Bullet Club's summary uses numbers not in the facts: 30.",
    ]);
  });

  it("keeps the prompt's scaffolding out of what members read", () => {
    const teams = verdict().teams;
    const [a, b, c] = verdict().reasons;
    expect(
      checkVerdict(
        verdict({
          teams: [{ ...teams[0], summary: 'The FACTS show no help this season.' }, teams[1]],
          reasons: [a, b, { ...c, text: 'Per T1.standing, Chinballs finished 5th.' }],
          confidenceNote: 'The facts are thin on the pick.',
        }),
        ctx,
      ),
    ).toEqual([
      "Bullet Club's summary mentions the facts or a fact id; write it as if you simply know.",
      'Reason 3 mentions the facts or a fact id; write it as if you simply know.',
    ]);
  });
});

describe('renderVerdict', () => {
  it('lays out the grades, winners and reasons for the takes', () => {
    const text = renderVerdict(verdict());
    expect(text).toContain('Bullet Club: This season D+, Long term A, Overall A-. A 12th-place team buying the future.');
    expect(text).toContain('This season winner: Chinballs. Long term winner: Bullet Club.');
    expect(text).toContain('- Benge is ranked #13.');
  });
});
