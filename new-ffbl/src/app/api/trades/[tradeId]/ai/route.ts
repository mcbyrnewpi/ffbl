// POST /api/trades/[tradeId]/ai: the commissioner's Retry for a completed trade's AI analysis. Fills
// in whatever is missing, and runs even over the monthly cap (owner, 2027-01-01).
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { overCap } from '@/server/ai/runs';
import { writeTradeAnalysis } from '@/server/ai/write';

export const maxDuration = 300;

export const POST = route(async (_request: Request, { params }: { params: Promise<{ tradeId: string }> }) => {
  await requireCommish();
  const { tradeId } = await params;
  const now = new Date();
  const wasOverCap = await overCap(now);
  const analysis = await writeTradeAnalysis(tradeId, { manual: true, now });
  return NextResponse.json({ analysis, overCap: wasOverCap });
});
