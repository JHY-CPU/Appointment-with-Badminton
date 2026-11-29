import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

/** 待审批周期预约列表（仅管理员） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可查看', 403);

  const rows = await db.recurringBooking.findMany({
    where: { status: 'PENDING' },
    include: {
      user: { select: { name: true } },
      venue: { select: { name: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return ok(
    rows.map((r) => ({
      id: r.id,
      userName: r.user.name,
      venueName: r.venue.name,
      courtNo: r.courtNo,
      weekday: r.weekday,
      startHour: r.startHour,
      endHour: r.endHour,
      weeks: r.weeks,
      startDate: r.startDate,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  );
}
