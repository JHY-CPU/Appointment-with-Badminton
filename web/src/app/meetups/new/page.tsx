import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { bookableDates } from '@/lib/booking';
import MeetupForm from './meetup-form';

export const dynamic = 'force-dynamic';

export default async function NewMeetupPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/meetups/new');

  const venues = await db.venue.findMany({
    select: { id: true, name: true, courtCount: true },
    orderBy: { createdAt: 'asc' },
  });
  return <MeetupForm venues={venues} dates={bookableDates()} />;
}
