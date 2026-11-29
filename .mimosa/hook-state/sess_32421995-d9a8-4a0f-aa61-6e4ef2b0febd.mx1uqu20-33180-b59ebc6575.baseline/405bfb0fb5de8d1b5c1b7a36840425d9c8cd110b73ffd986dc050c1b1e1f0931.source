import LiveBoard from './live-board';

export const dynamic = 'force-dynamic';

export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LiveBoard tournamentId={id} />;
}
