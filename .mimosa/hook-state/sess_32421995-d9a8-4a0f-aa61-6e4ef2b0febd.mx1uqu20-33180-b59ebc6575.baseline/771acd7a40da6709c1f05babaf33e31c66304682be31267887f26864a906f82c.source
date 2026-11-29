import { db } from '@/lib/db';
import { ok } from '@/lib/api';
import { todayStr } from '@/lib/booking';

/** 场馆列表（含今日预约数） */
export async function GET() {
  const venues = await db.venue.findMany({
    include: { _count: { select: { bookings: { where: { date: todayStr() } } } } },
    orderBy: { createdAt: 'asc' },
  });
  return ok(
    venues.map((v) => ({
      id: v.id,
      name: v.name,
      location: v.location,
      courtCount: v.courtCount,
      todayBookings: v._count.bookings,
    })),
  );
}
