// src/app/draft/page.tsx
// The draft room. ?year= shows another year's board, read-only (step 5b.4); the room itself is
// components/draft/DraftRoom.tsx.
import DraftRoom from '@/components/draft/DraftRoom';

export default async function DraftPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { year } = await searchParams;
  return <DraftRoom year={year ?? null} />;
}
