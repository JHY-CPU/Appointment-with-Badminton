import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { bookableDates, todayStr } from '@/lib/booking';
import BookingBoard from './booking-board';

export const dynamic = 'force-dynamic';

export default async function VenueBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string | string[]; court?: string | string[]; hour?: string | string[] }>;
}) {
  const { id } = await params;
  const venue = await db.venue.findUnique({ where: { id } });
  if (!venue) notFound();
  const user = await getCurrentUser();
  const query = await searchParams;
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const dates = bookableDates();
  const requestedDate = first(query.date);
  const requestedCourt = Number(first(query.court));
  const requestedHour = Number(first(query.hour));
  const initialDate = requestedDate && dates.includes(requestedDate) ? requestedDate : undefined;
  const initialCourt = Number.isInteger(requestedCourt) && requestedCourt >= 1 && requestedCourt <= venue.courtCount ? requestedCourt : undefined;
  const initialHour = Number.isInteger(requestedHour) && requestedHour >= venue.openHour && requestedHour < venue.closeHour ? requestedHour : undefined;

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
      dates={dates}
      today={todayStr()}
      initialDate={initialDate}
      initialCourt={initialCourt}
      initialHour={initialHour}
      loggedIn={!!user}
    />
  );
}
