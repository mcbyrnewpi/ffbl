import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeSeason } from '@/server/test/factories';
import { ensureSeason, loadLeagueState } from './load';

describe('loadLeagueState', () => {
  it('reads the active season row', async () => {
    const deadline = new Date('2027-08-01T04:00:00Z');
    await makeSeason(2027, { phase: 'POST_COMPLIANCE', tradeDeadline: deadline });
    await makeLeagueSettings({ activeSeason: 2027, currentSeason: 2026, tradeDeadline: new Date('2026-08-01T04:00:00Z') });
    expect(await loadLeagueState()).toMatchObject({ activeSeason: 2027, phase: 'POST_COMPLIANCE', draftYear: 2027, standingsYear: 2026, tradeDeadline: deadline });
  });

  it('falls back to the old settings before the backfill, and to defaults with no settings at all', async () => {
    await makeLeagueSettings({ currentSeason: 2026 });
    expect(await loadLeagueState()).toMatchObject({ activeSeason: 2027, phase: 'OFFSEASON', draftYear: 2027 });
    await prisma.leagueSettings.deleteMany();
    expect((await loadLeagueState()).limitsEnforced).toBe(true);
  });
});

describe('ensureSeason', () => {
  it('creates a missing season once and leaves an existing one alone', async () => {
    await ensureSeason(prisma, 2028);
    await prisma.season.update({ where: { year: 2028 }, data: { ffblChampion: 'Bullet Club' } });
    await ensureSeason(prisma, 2028);
    expect(await prisma.season.findUniqueOrThrow({ where: { year: 2028 } })).toMatchObject({ ffblChampion: 'Bullet Club', phase: 'OFFSEASON' });
  });
});
