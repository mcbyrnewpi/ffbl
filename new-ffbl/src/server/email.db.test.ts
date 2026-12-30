import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { prisma } from '@/lib/prisma';
import { makeTeam, makeUser } from '@/server/test/factories';

// Resend, faked: each call returns whatever `reply` says.
const calls: { kind: 'one' | 'batch'; payload: unknown }[] = [];
let reply: { error: { name: string; message: string } | null } = { error: null };
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: async (payload: unknown) => (calls.push({ kind: 'one', payload }), reply) };
    batch = { send: async (payload: unknown) => (calls.push({ kind: 'batch', payload }), reply) };
  },
}));

const { leagueEmails, loadEmailUsage, sendEmail, sendEmails, teamEmails } = await import('./email');

const body = createElement('p', null, 'hi');
const env = { ...process.env };
beforeEach(() => {
  calls.length = 0;
  reply = { error: null };
  process.env.RESEND_API_KEY = 're_test';
  delete process.env.TEST_EMAIL_OVERRIDE;
  delete process.env.EMAIL_FROM;
});
afterEach(() => {
  process.env = { ...env };
});

describe('sendEmails', () => {
  it('sends from the default address when EMAIL_FROM is unset, and records the recipients', async () => {
    const result = await sendEmail('ANNOUNCEMENT', { to: ['a@x.test', 'b@x.test'], subject: 'Hi', react: body });
    expect(result).toMatchObject({ sent: 2, failed: 0 });
    expect(calls).toEqual([{ kind: 'one', payload: expect.objectContaining({ from: 'FFBL Commissioner <onboarding@resend.dev>', to: ['a@x.test', 'b@x.test'] }) }]);
    expect(await prisma.emailSend.findFirstOrThrow()).toMatchObject({ kind: 'ANNOUNCEMENT', recipients: 2, failed: 0, errorName: null });
  });

  it('sends several emails as one batch', async () => {
    await sendEmails('ROSTER_NOTICE', [{ to: ['a@x.test'], subject: 'A', react: body }, { to: ['b@x.test', 'c@x.test'], subject: 'B', react: body }]);
    expect(calls.map((c) => c.kind)).toEqual(['batch']);
    expect(await prisma.emailSend.findFirstOrThrow()).toMatchObject({ recipients: 3 });
  });

  it('sends to the override address on preview, but login emails reach the real address', async () => {
    process.env.TEST_EMAIL_OVERRIDE = 'preview@x.test';
    await sendEmail('TRADE_ANNOUNCED', { to: ['a@x.test', 'b@x.test'], subject: 'T', react: body });
    await sendEmail('LOGIN', { to: ['me@x.test'], subject: 'L', react: body }, { useOverride: false });
    expect(calls.map((c) => (c.payload as { to: string[] }).to)).toEqual([['preview@x.test'], ['me@x.test']]);
  });

  it("records the cap's refusal instead of throwing, so the action behind it still stands", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reply = { error: { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' } };
    expect(await sendEmail('TRADE_ANNOUNCED', { to: ['a@x.test', 'b@x.test'], subject: 'T', react: body })).toMatchObject({ sent: 0, failed: 2 });
    expect(await prisma.emailSend.findFirstOrThrow()).toMatchObject({ recipients: 0, failed: 2, errorName: 'daily_quota_exceeded' });
    expect((await loadEmailUsage()).capDays).toHaveLength(1);
  });

  it('throws for login when asked, so the sign-in page can say it failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reply = { error: { name: 'daily_quota_exceeded', message: 'quota' } };
    await expect(sendEmail('LOGIN', { to: ['me@x.test'], subject: 'L', react: body }, { useOverride: false, throwOnFailure: true })).rejects.toThrow(/daily_quota_exceeded/);
  });

  it('sends nothing, and records a failure, without an API key', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.RESEND_API_KEY;
    expect(await sendEmail('INVITE', { to: ['a@x.test'], subject: 'I', react: body })).toMatchObject({ sent: 0, failed: 1, emailsFailed: 1 });
    expect(calls).toEqual([]);
    expect(await prisma.emailSend.findFirstOrThrow()).toMatchObject({ errorName: 'missing_api_key' });
  });

  it('skips an email with nobody to send to', async () => {
    expect(await sendEmail('TRADE_HELD', { to: [], subject: 'H', react: body })).toMatchObject({ sent: 0, failed: 0 });
    expect(calls).toEqual([]);
    expect(await prisma.emailSend.count()).toBe(0);
  });
});

describe('who gets league email', () => {
  it("is every team's managers and co-managers and the commissioner, not other signed-up users", async () => {
    const team = await makeTeam();
    await makeUser({ email: 'gm@x.test', teamId: team.id, isPrimaryManager: true });
    await makeUser({ email: 'co@x.test', teamId: team.id, isPrimaryManager: false });
    await makeUser({ email: 'boss@x.test', role: 'COMMISH' });
    await makeUser({ email: 'fan@x.test' });
    expect(await leagueEmails()).toEqual(['boss@x.test', 'co@x.test', 'gm@x.test']);
    expect(await teamEmails([team.id], { primaryOnly: true })).toEqual(new Map([[team.id, ['gm@x.test']]]));
  });
});
