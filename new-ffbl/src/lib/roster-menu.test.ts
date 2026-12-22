import { describe, expect, it } from 'vitest';
import type { LevelOption } from '@/server/roster/eligibility';
import { legalLevels, manageChoices } from './roster-menu';

const refuse = (level: 'AAA' | 'AA' | 'A'): LevelOption => ({ level, ok: false, reason: `No ${level}.` });
const allLegal: LevelOption[] = [
  { level: 'MLB', ok: true },
  { level: 'AAA', ok: true },
  { level: 'AA', ok: true },
  { level: 'A', ok: true },
];
const mlbOnly: LevelOption[] = [{ level: 'MLB', ok: true }, refuse('AAA'), refuse('AA'), refuse('A')];

describe('legalLevels', () => {
  it('lists only the levels the player may go to, highest first', () => {
    expect(legalLevels(allLegal)).toEqual(['MLB', 'AAA', 'AA', 'A']);
    expect(legalLevels(mlbOnly)).toEqual(['MLB']);
  });

  it('offers every level when the options could not be loaded: the server still checks', () => {
    expect(legalLevels(undefined)).toEqual(['MLB', 'AAA', 'AA', 'A']);
  });
});

describe('manageChoices', () => {
  it('leaves out the level an active player is already at, and has nothing to activate', () => {
    expect(manageChoices({ level: 'AAA', status: 'ACTIVE' }, allLegal)).toEqual({ levels: ['MLB', 'AA', 'A'], activate: 'none' });
  });

  it('offers no levels to an MLB player who is not eligible for the minors', () => {
    expect(manageChoices({ level: 'MLB', status: 'ACTIVE' }, mlbOnly).levels).toEqual([]);
  });

  it('offers every legal level to an active player who has none', () => {
    expect(manageChoices({ level: null, status: 'ACTIVE' }, allLegal).levels).toHaveLength(4);
  });

  it.each(['IL', 'IL_60', 'NA'])('activates a player on %s at his level when it is still legal', (status) => {
    expect(manageChoices({ level: 'AA', status }, allLegal)).toEqual({ levels: ['MLB', 'AAA', 'A'], activate: 'at-level' });
  });

  it('asks for a level when the player has none', () => {
    expect(manageChoices({ level: null, status: 'NA' }, mlbOnly)).toEqual({ levels: ['MLB'], activate: 'choose-level' });
  });

  it('asks for a level when he can no longer return to his own', () => {
    expect(manageChoices({ level: 'AA', status: 'IL' }, mlbOnly)).toEqual({ levels: ['MLB'], activate: 'choose-level' });
  });

  it('activates at his level when the options could not be loaded', () => {
    expect(manageChoices({ level: 'AA', status: 'IL' }, undefined).activate).toBe('at-level');
  });
});
