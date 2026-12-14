import { notFound } from 'next/navigation';
import { getViewer, isCommish } from '@/server/auth';

// Server-side gate for the client-rendered edit page: only the team's managers and
// the commissioner can open it. Saving is still checked again by each API route.
export default async function EditTeamLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ teamId: string }>;
}) {
  const { teamId } = await params;
  const viewer = await getViewer();

  const canOpen = isCommish(viewer) || (viewer !== null && viewer.teamId === teamId);
  if (!canOpen) notFound();

  return children;
}
