import { describe, expect, it } from 'vitest';
import { scriptDirection } from './prompts';

describe('scriptDirection', () => {
  it('gives only the scripts a direction', () => {
    expect(scriptDirection('rnd')).toBeNull();
    expect(scriptDirection('frontOffice')).toBeNull();
    expect(scriptDirection('seinfeld', () => 0)).toBe("Set it in Jerry's apartment. George told someone he made this trade himself, and the lie is getting away from him.");
  });

  it('sets a draft-night trade at the draft', () => {
    expect(scriptDirection('familyGuy', () => 0.99, true)).toMatch(/draft/);
    expect(scriptDirection('seinfeld', () => 0, true)).toMatch(/^Set it in Jerry's apartment, where the gang is following the FFBL draft live/);
  });

  it('adds a cameo to about one Family Guy scene in three', () => {
    expect(scriptDirection('familyGuy', () => 0.99)).not.toContain('Once,');
    expect(scriptDirection('familyGuy', () => 0)).toContain('Once, Peter bursts in');
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const cameos = Array.from({ length: 1000 }, () => scriptDirection('familyGuy', rand)).filter((d) => d!.includes('Once,')).length;
    expect(cameos).toBeGreaterThan(250);
    expect(cameos).toBeLessThan(450);
  });
});
