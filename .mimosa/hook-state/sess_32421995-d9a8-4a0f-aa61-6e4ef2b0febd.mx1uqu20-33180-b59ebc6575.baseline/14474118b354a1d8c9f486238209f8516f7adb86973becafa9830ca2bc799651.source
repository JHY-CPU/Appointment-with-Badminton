// 场地预约服务：透明公开 + 双保险防冲突
// 开放时段与预约上限为场馆级设置（Venue 表，管理员可调），此处仅为新建场馆的默认值。
import { db } from '@/lib/db';
import { notifyBookingSuccess, notify } from '@/lib/notify';

export const DEFAULT_OPEN_HOUR = 7;
export const DEFAULT_CLOSE_HOUR = 22;
export const DEFAULT_MAX_HOURS_PER_BOOKING = 3;
export const DEFAULT_MAX_HOURS_PER_USER_PER_DAY = 4;
export const BOOKABLE_DAYS_AHEAD = 14; // 可约未来 14 天

export class BookingError extends Error {}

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

/** 预约场地（事务内重叠校验 + 唯一约束兜底，杜绝同时段双订；限额取场馆设置） */
export async function bookCourt(params: BookParams) {
  const { userId, venueId, courtNo, date, startHour, hours } = params;

  const venue = await db.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new BookingError('场馆不存在');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BookingError('日期格式不正确');
  if (!bookableDates().includes(date)) throw new BookingError('只能预约今天起 14 天内的场地');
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

  const booking = await db.$transaction(async (tx) => {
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

    const mine = await tx.booking.findMany({ where: { userId, date } });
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

/** 候补计数（看板展示：每个被占用的格子上有多少人在排队） */
export async function waitlistCounts(venueId: string, date: string) {
  const entries = await db.waitlistEntry.findMany({
    where: { venueId, date, status: 'WAITING' },
  });
  const map = new Map<string, number>();
  for (const e of entries) {
    for (let h = e.startHour; h < e.endHour; h++) {
      const key = `${e.courtNo}-${h}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
  }
  return [...map.entries()].map(([key, count]) => {
    const [courtNo, startHour] = key.split('-').map(Number);
    return { courtNo, startHour, count };
  });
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
