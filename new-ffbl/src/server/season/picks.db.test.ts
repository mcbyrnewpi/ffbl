import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeTeam } from '@/server/test/factories';
import { generatePicks, pickYears } from './picks';

describe('generatePicks', () => {
  it('creates one pick per team per round, and only what is missing when run again', async () => {
    await makeLeagueSettings({ draftRounds: 2 });
    const a = await makeTeam();
    await makeTeam();
    expect(await generatePicks(prisma, 2029)).toBe(4);
    await prisma.draftPick.updateMany({ where: { originalOwnerId: a.id }, data: { currentOwnerId: (await makeTeam()).id } });
    expect(await generatePicks(prisma, 2029)).toBe(2); // only the new team's
    expect(await prisma.draftPick.count({ where: { year: 2029, originalOwnerId: a.id, currentOwnerId: a.id } })).toBe(0); // traded picks untouched
    expect(await prisma.season.findUnique({ where: { year: 2029 } })).not.toBeNull();
  });
});

describe('pickYears', () => {
  it("is the active season's draft and the ones after it", () => {
    expect(pickYears(2028, 1)).toEqual([2028, 2029]);
    expect(pickYears(2028, 0)).toEqual([2028]);
    expect(pickYears(2028, 2)).toEqual([2028, 2029, 2030]);
  });
});
