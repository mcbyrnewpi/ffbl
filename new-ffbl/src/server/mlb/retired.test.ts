import { describe, expect, it } from 'vitest';
import { isRetired, isPlayingAgain, syncStatusChange } from './retired';

const NOW = new Date('2026-12-30T12:00:00Z');

describe('isRetired', () => {
  it('trusts MLB saying so', () => {
    expect(isRetired({ status: { code: 'RM', description: 'Retired' } }, NOW)).toBe(true);
    expect(isRetired({ status: { description: 'Retired' } }, NOW)).toBe(true);
  });

  it('reads a retirement as his latest transaction (Pujols)', () => {
    const transactions = [
      { typeCode: 'SFA', date: '2021-05-17' },
      { typeCode: 'RET', typeDesc: 'Retired', effectiveDate: '2022-11-01' },
    ];
    expect(isRetired({ active: true, transactions }, NOW)).toBe(true);
  });

  it('ignores an old retirement he came back from', () => {
    const transactions = [
      { typeCode: 'RET', date: '2019-01-01' },
      { typeCode: 'SFA', date: '2024-02-01' },
    ];
    expect(isRetired({ active: true, transactions }, NOW)).toBe(false);
  });

  it('counts two years inactive without playing as retired (Lofton)', () => {
    expect(isRetired({ active: false, lastPlayedDate: '2024-09-29' }, NOW)).toBe(true);
    expect(isRetired({ active: false, lastPlayedDate: '2025-09-29' }, NOW)).toBe(false);
    expect(isRetired({ active: true, lastPlayedDate: '2020-09-29' }, NOW)).toBe(false);
  });

  it('is not retired on no evidence', () => {
    expect(isRetired({}, NOW)).toBe(false);
  });
});

describe('isPlayingAgain', () => {
  it('is active, as MLB sends it for current players: no last game listed (Judge, Dec 2026)', () => {
    expect(isPlayingAgain({ active: true }, NOW)).toBe(true);
  });

  it('checks the last game when MLB gives one', () => {
    expect(isPlayingAgain({ active: true, lastPlayedDate: '2025-08-01' }, NOW)).toBe(true);
    expect(isPlayingAgain({ active: true, lastPlayedDate: '2023-08-01' }, NOW)).toBe(false);
  });

  it('is never an inactive player', () => {
    expect(isPlayingAgain({ active: false, lastPlayedDate: '2026-08-01' }, NOW)).toBe(false);
    expect(isPlayingAgain({}, NOW)).toBe(false);
  });
});

describe('syncStatusChange', () => {
  const comeback = { active: true };

  it('retires an active player MLB shows as retired', () => {
    expect(syncStatusChange('IL', { status: { code: 'RM' } }, NOW)).toBe('RETIRE');
  });

  it("unretires a retired player who is playing again (owner, 2026-12-30)", () => {
    expect(syncStatusChange('RETIRED', comeback, NOW)).toBe('UNRETIRE');
  });

  it('leaves everyone else alone, so a manager\'s IL or NA choice survives', () => {
    expect(syncStatusChange('NA', comeback, NOW)).toBeNull();
    expect(syncStatusChange('RETIRED', { status: { code: 'RM' } }, NOW)).toBeNull();
    expect(syncStatusChange('RETIRED', { active: false, lastPlayedDate: '2020-01-01' }, NOW)).toBeNull();
  });
});
