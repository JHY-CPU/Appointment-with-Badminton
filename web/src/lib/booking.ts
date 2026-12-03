// 场地预约服务：透明公开 + 双保险防冲突
// 开放时段与预约上限为场馆级设置（Venue 表，管理员可调），此处仅为新建场馆的默认值。
import type { Booking } from '@prisma/client';
import { db } from '@/lib/db';
import { notifyBookingSuccess, notify } from '@/lib/notify';

export const DEFAULT_OPEN_HOUR = 7;
export const DEFAULT_CLOSE_HOUR = 22;
export const DEFAULT_MAX_HOURS_PER_BOOKING = 3;
export const DEFAULT_MAX_HOURS_PER_USER_PER_DAY = 4;
export const BOOKABLE_DAYS_AHEAD = 14; // 可约未来 14 天

/**
 * 周期预约可申请的最大天数（今天起算，含今天）。
 * 默认 182 天 ≈ 一个学期；可用环境变量 RECURRING_MAX_DAYS 覆盖（限 7-366 天，非法值回退默认）。
 */
export const RECURRING_MAX_DAYS = (() => {
  const n = Number(process.env.RECURRING_MAX_DAYS);
  return Number.isInteger(n) && n >= 7 && n <= 366 ? n : 182;
})();

export class BookingError extends Error {}

/**
 * 是否为数据库层预约冲突（唯一键/触发器兜底）。
 * SQLite 触发器以 RAISE(ABORT,'booking_overlap') 报错，Prisma 6 会把它映射为
 * P2003（消息为通用 foreign key 文案，原始 booking_overlap 文本被吞掉），
 * 因此同时识别 P2003 与错误文本里的 booking_overlap / SQLITE_CONSTRAINT。
 * 事务内只有 Booking 一次 insert，P2003 在这里即可判定为区间冲突；
 * 事务内抛出的业务 BookingError 不在此转换。
 */
function isBookingOverlapError(err: unknown): boolean {
  if (err instanceof BookingError) return false;
  if (err && typeof err === 'object' && (err as { code?: unknown }).code === 'P2003') {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return /booking_overlap|SQLITE_CONSTRAINT/i.test(message);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

/** 可预约日期列表（今天起 BOOKABLE_DAYS_AHEAD 天） */
export function bookableDates(): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = 0; i < BOOKABLE_DAYS_AHEAD; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    out.push(toDateStr(d));
  }
  return out;
}

/** 周期预约学期窗口：今天 .. 今天 + RECURRING_MAX_DAYS 天（YYYY-MM-DD） */
export function recurringDateWindow(): { start: string; end: string } {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + RECURRING_MAX_DAYS);
  return { start: toDateStr(now), end: toDateStr(end) };
}

/** 从今天起，下一个指定 weekday 的日期起，连续 weeks 周的日期列表（今天同 weekday 从下周开始） */
export function recurringDatesForWeekday(weekday: number, weeks: number): string[] {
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

function isFutureSlot(date: string, startHour: number): boolean {
  const slot = new Date(`${date}T${pad(startHour)}:00:00`);
  return !Number.isNaN(slot.getTime()) && slot.getTime() > Date.now();
}

export interface BoardData {
  venue: {
    id: string;
    name: string;
    location: string;
    courtCount: number;
    openHour: number;
    closeHour: number;
    maxHoursPerBooking: number;
    maxHoursPerUserPerDay: number;
  };
  date: string;
  hours: number[];
  courts: number[];
  bookings: {
    id: string;
    courtNo: number;
    startHour: number;
    endHour: number;
    userId: string;
    userName: string;
    note: string;
  }[];
  waitlistCounts: { courtNo: number; startHour: number; count: number }[];
}

/** 预约看板：全部场地 × 时段 + 预约人（公开透明，正是防争执的关键） */
export async function getBoard(venueId: string, date: string): Promise<BoardData> {
  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new BookingError('场馆不存在');

  const bookings = await db.booking.findMany({
    where: { venueId, date },
    include: { user: { select: { id: true, name: true } } },
    orderBy: [{ courtNo: 'asc' }, { startHour: 'asc' }],
  });

  const hours: number[] = [];
  for (let h = venue.openHour; h < venue.closeHour; h++) hours.push(h);
  const courts: number[] = [];
  for (let c = 1; c <= venue.courtCount; c++) courts.push(c);

  return {
    venue: {
      id: venue.id,
      name: venue.name,
      location: venue.location,
      courtCount: venue.courtCount,
      openHour: venue.openHour,
      closeHour: venue.closeHour,
      maxHoursPerBooking: venue.maxHoursPerBooking,
      maxHoursPerUserPerDay: venue.maxHoursPerUserPerDay,
    },
    date,
    hours,
    courts,
    bookings: bookings.map((b) => ({
      id: b.id,
      courtNo: b.courtNo,
      startHour: b.startHour,
      endHour: b.endHour,
      userId: b.userId,
      userName: b.user.name,
      note: b.note,
    })),
    waitlistCounts: await waitlistCounts(venueId, date),
  };
}

export interface BookParams {
  userId: string;
  venueId: string;
  courtNo: number;
  date: string;
  startHour: number;
  hours: number;
  note?: string;
}

/**
 * 预约场地（事务内重叠校验 + 唯一约束兜底，杜绝同时段双订；限额取场馆设置）。
 * opts.allowRecurringDates：周期预约审批生成时置 true，日期校验改用学期窗口
 * （recurringDateWindow）而非散客的 14 天窗口；其余校验完全一致。
 */
export async function bookCourt(params: BookParams, opts: { allowRecurringDates?: boolean } = {}) {
  const { userId, venueId, courtNo, date, startHour, hours } = params;

  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new BookingError('场馆不存在');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BookingError('日期格式不正确');
  if (opts.allowRecurringDates) {
    // 周期预约：落学期窗口内即可（是否已开始由下方 isFutureSlot 统一校验）
    const win = recurringDateWindow();
    if (date < win.start || date > win.end) {
      throw new BookingError(`超出周期预约可预约范围（最多 ${RECURRING_MAX_DAYS} 天）`);
    }
  } else if (!bookableDates().includes(date)) {
    throw new BookingError('只能预约今天起 14 天内的场地');
  }
  if (!Number.isInteger(courtNo) || courtNo < 1 || courtNo > venue.courtCount) {
    throw new BookingError('场地号不正确');
  }
  if (!Number.isInteger(startHour) || startHour < venue.openHour || startHour >= venue.closeHour) {
    throw new BookingError(`预约时段需在 ${pad(venue.openHour)}:00 - ${pad(venue.closeHour)}:00 之间`);
  }
  if (!Number.isInteger(hours) || hours < 1 || hours > venue.maxHoursPerBooking) {
    throw new BookingError(`单笔最多预约 ${venue.maxHoursPerBooking} 小时`);
  }
  const endHour = startHour + hours;
  if (endHour > venue.closeHour) {
    throw new BookingError(`预约时段需在 ${pad(venue.openHour)}:00 - ${pad(venue.closeHour)}:00 之间（本馆 ${pad(venue.closeHour)}:00 关门）`);
  }
  if (!isFutureSlot(date, startHour)) throw new BookingError('不能预约已过去的时段');

  // 数据库触发器兜底：多时段区间重叠时 Booking_no_overlap_* 会在 DB 层 ABORT，
  // 并发/多实例下事务内重叠查询可能同时通过，这里统一转换为面向用户的业务错误。
  let booking: Booking;
  try {
    booking = await db.$transaction(async (tx) => {
      const overlap = await tx.booking.findFirst({
        where: {
          venueId,
          courtNo,
          date,
          startHour: { lt: endHour },
          endHour: { gt: startHour },
        },
      });
      if (overlap) {
        throw new BookingError(
          `预约失败：${courtNo} 号场 ${pad(overlap.startHour)}:00-${pad(overlap.endHour)}:00 已被 ${overlap.userId === userId ? '你' : '其他同学'} 预约`,
        );
      }

      const mine = await tx.booking.findMany({ where: { userId, date, venueId } });
      const used = mine.reduce((s, b) => s + (b.endHour - b.startHour), 0);
      if (used + hours > venue.maxHoursPerUserPerDay) {
        throw new BookingError(
          `每人每天在本馆最多预约 ${venue.maxHoursPerUserPerDay} 小时（你今天已约 ${used} 小时）`,
        );
      }

      return tx.booking.create({
        data: {
          venueId,
          courtNo,
          date,
          startHour,
          endHour,
          userId,
          note: (params.note ?? '').slice(0, 50),
        },
      });
    });
  } catch (err) {
    // 触发器/唯一约束命中的并发冲突 → 友好提示；其余错误（含事务内 BookingError）照旧抛出
    if (isBookingOverlapError(err)) {
      throw new BookingError('该时段刚被其他用户预约或数据已变化，请刷新后重试');
    }
    throw err;
  }

  // 预约成功通知（事务成功后）
  await notifyBookingSuccess({
    id: booking.id,
    userId,
    venueName: venue.name,
    courtNo,
    date,
    startHour,
    endHour,
  });
  return booking;
}

/** 取消预约（本人或管理员；已开始的时段不可取消）。取消后自动处理候补递补。 */
export async function cancelBooking(bookingId: string, userId: string, isAdmin: boolean) {
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw new BookingError('预约记录不存在');
  if (booking.userId !== userId && !isAdmin) throw new BookingError('只能取消自己的预约');
  if (!isFutureSlot(booking.date, booking.startHour)) {
    throw new BookingError('该时段已开始或已过去，无法取消');
  }
  await db.booking.delete({ where: { id: booking.id } });

  // 周期预约生成的时段被取消 → 通知管理员（联动追踪）
  if (booking.note.includes('周期预约')) {
    const admins = await db.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
    for (const a of admins) {
      await notify({
        userId: a.id,
        type: 'RECURRING_REVIEWED',
        title: '周期预约时段被取消',
        body: `${booking.date} ${pad(booking.startHour)}:00-${pad(booking.endHour)}:00 的周期预约时段已被用户取消（${booking.note}）`,
        link: '/venues',
      });
    }
  }

  // 候补递补：释放的时段按排队顺序自动为候补者预约
  await processWaitlist(booking.venueId, booking.date);
}

// ---------- 候补队列 ----------

const MAX_WAITLIST_PER_SLOT = 10;

/** 加入候补（满员时段；每时段每人一份，上限 10 人） */
export async function joinWaitlist(params: {
  userId: string;
  venueId: string;
  courtNo: number;
  date: string;
  startHour: number;
  endHour: number;
}) {
  const { userId, venueId, courtNo, date, startHour, endHour } = params;
  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new BookingError('场馆不存在');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BookingError('日期格式不正确');
  if (!bookableDates().includes(date)) throw new BookingError('只能候补未来 14 天内的时段');

  // 与 bookCourt 同强度校验，防止绕过预约接口直接构造非法候补（脏数据/越权时段）
  if (!Number.isInteger(courtNo) || courtNo < 1 || courtNo > venue.courtCount) {
    throw new BookingError('场地号不正确');
  }
  if (!Number.isInteger(startHour)) throw new BookingError('起始时段不正确');
  if (startHour < venue.openHour) {
    throw new BookingError(`候补时段需在 ${pad(venue.openHour)}:00 - ${pad(venue.closeHour)}:00 之间`);
  }
  if (!Number.isInteger(endHour)) throw new BookingError('结束时段的格式不正确');
  if (endHour > venue.closeHour) {
    throw new BookingError(`候补时段需在 ${pad(venue.openHour)}:00 - ${pad(venue.closeHour)}:00 之间（本馆 ${pad(venue.closeHour)}:00 关门）`);
  }
  if (endHour <= startHour) throw new BookingError('结束时间必须晚于开始时间');
  if (endHour - startHour > venue.maxHoursPerBooking) {
    throw new BookingError(`单笔最多候补 ${venue.maxHoursPerBooking} 小时`);
  }
  if (!isFutureSlot(date, startHour)) throw new BookingError('该时段已开始');

  const dup = await db.waitlistEntry.findFirst({
    where: { venueId, courtNo, date, startHour, userId, status: 'WAITING' },
  });
  if (dup) throw new BookingError('你已在该时段候补队列中');

  // 已持有重叠预约的用户无需候补
  const ownOverlap = await db.booking.findFirst({
    where: {
      userId,
      venueId,
      date,
      startHour: { lt: endHour },
      endHour: { gt: startHour },
    },
  });
  if (ownOverlap) {
    throw new BookingError(
      `你已持有该时段的预约（${pad(ownOverlap.startHour)}:00-${pad(ownOverlap.endHour)}:00），无需候补`,
    );
  }

  const count = await db.waitlistEntry.count({
    where: { venueId, courtNo, date, startHour, status: 'WAITING' },
  });
  if (count >= MAX_WAITLIST_PER_SLOT) throw new BookingError('该时段候补人数已满');

  return db.waitlistEntry.create({
    data: { venueId, courtNo, date, startHour, endHour, userId },
  });
}

/** 取消候补（本人） */
export async function cancelWaitlist(entryId: string, userId: string) {
  const entry = await db.waitlistEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new BookingError('候补记录不存在');
  if (entry.userId !== userId) throw new BookingError('只能取消自己的候补');
  if (entry.status !== 'WAITING') throw new BookingError('该候补已处理');
  await db.waitlistEntry.update({ where: { id: entryId }, data: { status: 'CANCELLED' } });
}

/** 我的候补 */
export async function myWaitlist(userId: string) {
  const rows = await db.waitlistEntry.findMany({
    where: { userId, status: 'WAITING' },
    include: { venue: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return rows.map((e) => ({
    id: e.id,
    venueName: e.venue.name,
    courtNo: e.courtNo,
    date: e.date,
    startHour: e.startHour,
    endHour: e.endHour,
  }));
}

/**
 * 候补递补：有人取消后按排队顺序尝试自动预约。
 * 每个候补尝试完整走一遍 bookCourt 校验（冲突/每日上限都会跳过），成功即通知。
 */
export async function processWaitlist(venueId: string, date: string): Promise<void> {
  const entries = await db.waitlistEntry.findMany({
    where: { venueId, date, status: 'WAITING' },
    orderBy: { createdAt: 'asc' },
    take: 30,
  });
  for (const entry of entries) {
    try {
      const booking = await bookCourt({
        userId: entry.userId,
        venueId: entry.venueId,
        courtNo: entry.courtNo,
        date: entry.date,
        startHour: entry.startHour,
        hours: entry.endHour - entry.startHour,
        note: '候补自动预约',
      });
      await db.waitlistEntry.update({
        where: { id: entry.id },
        data: { status: 'FULFILLED', fulfilledBookingId: booking.id },
      });
      await notify({
        userId: entry.userId,
        type: 'WAITLIST_FULFILLED',
        title: '候补成功！场地已为你自动预约',
        body: `你候补的 ${entry.courtNo} 号场 ${entry.date} ${pad(entry.startHour)}:00-${pad(entry.endHour)}:00 已释放，系统已自动为你预约`,
        link: '/venues',
      });
    } catch {
      // 该候补者不满足（每日上限/时段冲突等）→ 尝试队列中的下一位
      continue;
    }
  }
}

export interface WaitlistCountEntry {
  courtNo: number;
  startHour: number;
  endHour: number;
}

/**
 * 候补计数区间夹取（纯函数，便于单测）：
 * 越界/非法 entry 直接跳过，时段夹在 [openHour, closeHour) 内。
 * 即使库里有历史脏数据，也不会让看板响应体被放大。
 */
export function clampWaitlistCounts(
  entries: WaitlistCountEntry[],
  bounds: { courtCount: number; openHour: number; closeHour: number },
): { courtNo: number; startHour: number; count: number }[] {
  const map = new Map<string, number>();
  for (const e of entries) {
    if (!Number.isInteger(e.courtNo) || e.courtNo < 1 || e.courtNo > bounds.courtCount) continue;
    if (!Number.isInteger(e.startHour) || !Number.isInteger(e.endHour)) continue;
    const from = Math.max(bounds.openHour, e.startHour);
    const to = Math.min(bounds.closeHour, e.endHour);
    for (let h = from; h < to; h += 1) {
      const key = `${e.courtNo}-${h}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
  }
  return [...map.entries()].map(([key, count]) => {
    const [courtNo, startHour] = key.split('-').map(Number);
    return { courtNo, startHour, count };
  });
}

/** 候补计数（看板展示：每个被占用的格子上有多少人在排队） */
export async function waitlistCounts(venueId: string, date: string) {
  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) return [];
  const entries = await db.waitlistEntry.findMany({
    where: { venueId, date, status: 'WAITING' },
  });
  return clampWaitlistCounts(entries, venue);
}

/** 我的预约（含场馆名，按时间倒序） */
export async function myBookings(userId: string) {
  const rows = await db.booking.findMany({
    where: { userId },
    include: { venue: { select: { name: true } } },
    orderBy: [{ date: 'desc' }, { startHour: 'desc' }],
    take: 50,
  });
  return rows.map((b) => ({
    id: b.id,
    venueName: b.venue.name,
    courtNo: b.courtNo,
    date: b.date,
    startHour: b.startHour,
    endHour: b.endHour,
    note: b.note,
    upcoming: isFutureSlot(b.date, b.startHour),
  }));
}
