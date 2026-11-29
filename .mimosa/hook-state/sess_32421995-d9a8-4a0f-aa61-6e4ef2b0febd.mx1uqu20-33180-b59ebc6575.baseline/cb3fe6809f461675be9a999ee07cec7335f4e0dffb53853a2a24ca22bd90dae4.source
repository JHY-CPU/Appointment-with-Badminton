import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { bookableDates, todayStr } from '@/lib/booking';
import BookingBoard from './booking-board';

export const dynamic = 'force-dynamic';

export default async function VenueBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const venue = await db.venue.findUnique({ where: { id } });
  if (!venue) notFound();

  return (
    <BookingBoard
      venue={{
        id: venue.id,
        name: venue.name,
        location: venue.location,
        courtCount: venue.courtCount,
        openHour: venue.openHour,
        closeHour: venue.closeHour,
        maxHoursPerBooking: venue.maxHoursPerBooking,
        maxHoursPerUserPerDay: venue.maxHoursPerUserPerDay,
      }}
      dates={bookableDates()}
      today={todayStr()}
    />
  );
}
