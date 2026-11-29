// 周期性预约：申请 → 管理员批准 → 自动生成整学期预约（冲突周自动跳过并记录）
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { bookableDates, toDateStr } from '@/lib/booking';
import { notify } from '@/lib/notify';

const pad = (n: number) => String(n).padStart(2, '0');

/** 从今天起，下一个指定 weekday 的日期起，连续 weeks 周的日期列表 */
export function upcomingDatesForWeekday(weekday: number, weeks: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  let diff = (weekday - d.getDay() + 7) % 7;
  if (diff === 0) diff = 7; // 今天同 weekday 也从下周开始
  d.setDate(d.getDate() + diff);
  for (let i = 0; i < weeks; i++) {
    out.push(toDateStr(d));
    d.setDate(d.getDate() + 7);
  }
  return out;
}

/** 提交周期预约申请 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const venueId = String(body.venueId ?? '');
  const courtNo = Number(body.courtNo);
  const weekday = Number(body.weekday);
  const startHour = Number(body.startHour);
  const endHour = Number(body.endHour);
  const weeks = Number(body.weeks);
  const note = String(body.note ?? '').slice(0, 100);

  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) return fail('场馆不存在', 404);
  if (!Number.isInteger(courtNo) || courtNo < 1 || courtNo > venue.courtCount) return fail('场地号不正确');
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return fail('星期不正确');
  if (
    !Number.isInteger(startHour) ||
    startHour < venue.openHour ||
    startHour >= venue.closeHour ||
    !Number.isInteger(endHour) ||
    endHour <= startHour ||
    endHour > venue.closeHour
  ) {
    return fail(`时段需在 ${pad(venue.openHour)}:00 - ${pad(venue.closeHour)}:00 之间`);
  }
  if (!Number.isInteger(weeks) || weeks < 2 || weeks > 20) return fail('周期次数需为 2-20 周');

  const dates = upcomingDatesForWeekday(weekday, weeks);
  const invalid = dates.find((d) => !bookableDates().includes(d));
  if (invalid) return fail(`生成的日期超出可预约范围（${invalid}），请减少周数`);

  const request = await db.recurringBooking.create({
    data: {
      userId: user.id,
      venueId,
      courtNo,
      weekday,
      startHour,
      endHour,
      weeks,
      startDate: dates[0],
      note,
    },
  });

  // 通知管理员有新申请
  const admins = await db.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
  for (const a of admins) {
    await notify({
      userId: a.id,
      type: 'RECURRING_REVIEWED',
      title: '新的周期预约申请',
      body: `${user.name} 申请 ${venue.name} ${courtNo} 号场 每周${'日一二三四五六'[weekday]} ${pad(startHour)}:00-${pad(endHour)}:00 × ${weeks} 周`,
      link: '/venues/settings',
      dedupeKey: `recurring-new-${request.id}-${Date.now()}`,
    });
  }

  return ok({ id: request.id, startDate: dates[0], dates }, 201);
}

/** 我的周期预约申请 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  const rows = await db.recurringBooking.findMany({
    where: { userId: user.id },
    include: { venue: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return ok(
    rows.map((r) => ({
      id: r.id,
      venueName: r.venue.name,
      courtNo: r.courtNo,
      weekday: r.weekday,
      startHour: r.startHour,
      endHour: r.endHour,
      weeks: r.weeks,
      startDate: r.startDate,
      note: r.note,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
  );
}
