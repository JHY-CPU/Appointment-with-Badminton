import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import TournamentForm from './tournament-form';

export const dynamic = 'force-dynamic';

export default async function NewTournamentPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/tournaments/new');
  return <TournamentForm />;
}
