// 周期性预约：申请 → 管理员批准 → 自动生成整学期预约（冲突周自动跳过并记录）
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  RECURRING_MAX_DAYS,
  recurringDateWindow,
  recurringDatesForWeekday,
} from '@/lib/booking';
import { notify } from '@/lib/notify';
import { rateLimit } from '@/lib/ratelimit';

const pad = (n: number) => String(n).padStart(2, '0');

/** 提交周期预约申请 */
async function __POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 周期申请会通知全部管理员，限制提交频率防刷
  if (!rateLimit(`recurring:apply:${user.id}`, 5, 60 * 60 * 1000)) {
    return fail('申请过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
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
  // 与单次预约同一口径：批准后每周都要走 bookCourt，超长的申请一周也生成不了
  if (endHour - startHour > venue.maxHoursPerBooking) {
    return fail(`单次最长预约 ${venue.maxHoursPerBooking} 小时`);
  }

  const dates = recurringDatesForWeekday(weekday, weeks);
  // 周期预约不受散客 14 天窗口限制：最后一周落在学期窗口内即可
  const window = recurringDateWindow();
  const lastDate = dates[dates.length - 1];
  if (lastDate > window.end) {
    return fail(`超出周期预约可申请范围（最多 ${RECURRING_MAX_DAYS} 天）`);
  }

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

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
