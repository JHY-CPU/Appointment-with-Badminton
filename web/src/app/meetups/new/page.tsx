import { db } from '@/lib/db';
import { bookableDates } from '@/lib/booking';
import MeetupForm from './meetup-form';

export const dynamic = 'force-dynamic';

export default async function NewMeetupPage() {
  const venues = await db.venue.findMany({
    select: { id: true, name: true, courtCount: true },
    orderBy: { createdAt: 'asc' },
  });
  return <MeetupForm venues={venues} dates={bookableDates()} />;
}
