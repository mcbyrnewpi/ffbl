// src/app/api/admin/generate-draft-picks/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/server/auth-options';
import { generatePicks } from '@/server/season/picks';

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;

  if (user?.role !== 'ADMIN' && user?.role !== 'COMMISH') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  try {
    const { year } = await req.json();
    const targetYear = parseInt(year);
    if (!targetYear) return NextResponse.json({ error: 'Year is required' }, { status: 400 });

    // The same generator End season uses (server/season/picks.ts): adds only what's missing.
    const created = await generatePicks(prisma, targetYear);

    return NextResponse.json({ 
      message: `Generated ${created} picks for ${targetYear}.` 
    });

  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}