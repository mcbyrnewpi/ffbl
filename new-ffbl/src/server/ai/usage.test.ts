import { describe, expect, it } from 'vitest';
import { aiUsageMessage, dollars, summarizeAiUsage } from './usage';

describe('summarizeAiUsage', () => {
  it('adds up the month by model, most spent first', () => {
    const usage = summarizeAiUsage(
      [
        { model: 'anthropic/claude-haiku-5.5', status: 'OK', costUsd: 0.002 },
        { model: 'openai/gpt-6-luna', status: 'OK', costUsd: 0.004 },
        { model: 'anthropic/claude-haiku-5.5', status: 'FAILED', costUsd: 0 },
      ],
      10,
    );
    expect(usage).toMatchObject({ cap: 10, runs: 3, failed: 1, advice: 'ok' });
    expect(usage.spent).toBeCloseTo(0.006);
    expect(usage.byModel.map((m) => [m.model, m.runs])).toEqual([
      ['openai/gpt-6-luna', 1],
      ['anthropic/claude-haiku-5.5', 2],
    ]);
  });

  it('warns at 80% of the cap and says when automatic runs stop', () => {
    expect(summarizeAiUsage([{ model: 'm', status: 'OK', costUsd: 8 }], 10).advice).toBe('watch');
    const over = summarizeAiUsage([{ model: 'm', status: 'OK', costUsd: 10 }], 10);
    expect(over.advice).toBe('over');
    expect(aiUsageMessage(over)).toMatch(/won't get takes automatically until next month/);
  });

  it('shows tiny amounts as under a cent', () => {
    expect(dollars(0)).toBe('$0.00');
    expect(dollars(0.0000038)).toBe('under $0.01');
    expect(dollars(2.5)).toBe('$2.50');
  });
});
