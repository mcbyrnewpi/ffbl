// GET /api/admin/email-usage: the last 30 days of email against Resend's daily cap (commissioner only).
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { loadEmailUsage } from '@/server/email';
import { usageAdvice } from '@/server/email-usage';
import { route } from '@/server/http';

export const GET = route(async () => {
  await requireCommish();
  const usage = await loadEmailUsage();
  return NextResponse.json({ ...usage, message: usageAdvice(usage) });
});
