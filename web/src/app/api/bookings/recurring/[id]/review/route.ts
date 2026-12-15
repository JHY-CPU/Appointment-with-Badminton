import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { bookCourt, toDateStr, todayStr, BookingError } from '@/lib/booking';
import { notify } from '@/lib/notify';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

const pad = (n: number) => String(n).padStart(2, '0');

/** 审批周期预约（仅管理员）：批准后自动生成各周预约，冲突周跳过并记录 */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可审批', 403);
  if (!rateLimit(`recurring:review:${user.id}`, 60, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const request = await db.recurringBooking.findUnique({
    where: { id },
    include: { venue: { select: { name: true } } },
  });
  if (!request) return fail('申请不存在', 404);
  if (request.status !== 'PENDING') return fail('该申请已处理');

  const body = await readJson(req) as Record<string, unknown>;
  const approve = body.approve === true;

  if (!approve) {
    // 条件更新占位：并发审批时只有第一个请求能把 PENDING → REJECTED
    const claimed = await db.recurringBooking.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'REJECTED', reviewedById: user.id },
    });
    if (claimed.count === 0) return fail('该申请已处理');
    await notify({
      userId: request.userId,
      type: 'RECURRING_REVIEWED',
      title: '周期预约申请未通过',
      body: `你申请的 ${request.venue.name} 每周${'日一二三四五六'[request.weekday]} ${pad(request.startHour)}:00 时段未被批准`,
      link: '/venues',
    });
    return ok({ status: 'REJECTED' });
  }

  // 以申请保存的 startDate 为锚点逐周生成（不再按审批日重算，避免批准延迟导致计划漂移）
  const start = new Date(`${request.startDate}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.startDate) || Number.isNaN(start.getTime())) {
    return fail('申请的开始日期异常，无法生成');
  }
  const dates: string[] = [];
  for (let i = 0; i < request.weeks; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 7);
    dates.push(toDateStr(d));
  }

  // 条件更新占位（PENDING → APPROVED）：防止双管理员并发审批重复生成整学期预约；
  // 生成失败时不回滚占位（避免已建预约与状态不一致），由管理员手动重置申请处理。
  const claimed = await db.recurringBooking.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'APPROVED', reviewedById: user.id },
  });
  if (claimed.count === 0) return fail('该申请已处理');

  const today = todayStr();
  const created: string[] = [];
  const skipped: { date: string; reason: string }[] = [];
  for (const date of dates) {
    if (date < today) {
      skipped.push({ date, reason: '已过期' });
      continue;
    }
    try {
      await bookCourt(
        {
          userId: request.userId,
          venueId: request.venueId,
          courtNo: request.courtNo,
          date,
          startHour: request.startHour,
          hours: request.endHour - request.startHour,
          note: `周期预约 #${request.id.slice(-6)}`,
        },
        { allowRecurringDates: true },
      );
      created.push(date);
    } catch (e) {
      skipped.push({ date, reason: e instanceof BookingError ? e.message : '未知错误' });
    }
  }

  const result = { created, skipped, generatedAt: new Date().toISOString() };
  if (created.length === 0) {
    // 一周都没生成（全部过期或被占用）：不能留在「已批准」，改回未通过并向申请人说明
    await db.recurringBooking.updateMany({
      where: { id, status: 'APPROVED', reviewedById: user.id },
      data: { status: 'REJECTED', result: JSON.stringify(result) },
    });
    await notify({
      userId: request.userId,
      type: 'RECURRING_REVIEWED',
      title: '周期预约未能生成',
      body: `${request.venue.name} ${request.courtNo} 号场 每周${'日一二三四五六'[request.weekday]} ${pad(request.startHour)}:00-${pad(request.endHour)}:00 没有可预约的周（已过期或已被占用），请重新提交申请`,
      link: '/venues',
    });
    return ok({ status: 'REJECTED', created: 0, skipped });
  }
  await db.recurringBooking.update({
    where: { id },
    data: { result: JSON.stringify(result) },
  });

  await notify({
    userId: request.userId,
    type: 'RECURRING_REVIEWED',
    title: skipped.length === 0 ? '周期预约已批准' : '周期预约已批准（部分周被跳过）',
    body: `${request.venue.name} ${request.courtNo} 号场 每周${'日一二三四五六'[request.weekday]} ${pad(request.startHour)}:00-${pad(request.endHour)}:00：成功 ${created.length} 周${skipped.length > 0 ? `，跳过 ${skipped.length} 周（已过期/时段冲突或超出个人限额）` : ''}`,
    link: '/venues',
  });

  return ok({ status: 'APPROVED', created: created.length, skipped });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
