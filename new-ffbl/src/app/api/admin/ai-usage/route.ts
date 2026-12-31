// GET /api/admin/ai-usage: this month's AI spend against the cap (commissioner only).
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { loadAiUsage } from '@/server/ai/runs';
import { aiUsageMessage } from '@/server/ai/usage';

export const GET = route(async () => {
  await requireCommish();
  const usage = await loadAiUsage();
  return NextResponse.json({ ...usage, message: aiUsageMessage(usage) });
});
