// 场馆利用率统计（F6）：纯聚合函数（便于单测）+ 数据库查询封装。
// 统计口径：
//   - 容量 = 天数 × 场地数 × 每日开放时长（closeHour - openHour）；
//   - 已约小时 = 各预约时长 (endHour - startHour) 之和；
//   - 利用率 = 已约小时 / 容量，保留 1 位小数；
//   - 按日期/按时段/按场地三个维度均补零，保证输出行数固定。
import { db } from '@/lib/db';

/** 统计日期范围（YYYY-MM-DD，含首尾两天） */
export interface VenueStatsRange {
  from: string;
  to: string;
}

/** 默认统计窗口：最近 30 天（含今天） */
export const DEFAULT_RANGE_DAYS = 30;
/** 单次统计窗口上限：180 天（含首尾） */
export const MAX_RANGE_DAYS = 180;

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 严格解析 YYYY-MM-DD：格式非法或日历非法（如 2026-02-30）返回 null */
function parseDateUtc(value: string): number | null {
  const match = DATE_RE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ts = Date.UTC(year, month - 1, day);
  const d = new Date(ts);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return ts;
}

function formatDateUtc(ts: number): string {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** 服务器本地时区下的「今天」，以 UTC 时间戳承载日期，避免时区/夏令时干扰日期差 */
function localTodayUtc(): number {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/** 默认统计窗口：最近 30 天（含今天），用于非法/缺失参数回退 */
export function defaultVenueStatsRange(): VenueStatsRange {
  const to = localTodayUtc();
  return {
    from: formatDateUtc(to - (DEFAULT_RANGE_DAYS - 1) * MS_PER_DAY),
    to: formatDateUtc(to),
  };
}

/**
 * 校验并规范化日期范围。
 * - 格式/日历非法、缺失、from > to、窗口超过 180 天 → 回退默认最近 30 天；
 * - 合法则原样返回（统一补零为 YYYY-MM-DD）。
 */
export function normalizeRange(fromRaw?: string | null, toRaw?: string | null): VenueStatsRange {
  const fallback = defaultVenueStatsRange();
  if (typeof fromRaw !== 'string' || typeof toRaw !== 'string') return fallback;

  const from = parseDateUtc(fromRaw);
  const to = parseDateUtc(toRaw);
  if (from === null || to === null) return fallback;

  const days = (to - from) / MS_PER_DAY + 1;
  if (from > to || days > MAX_RANGE_DAYS) return fallback;

  return { from: formatDateUtc(from), to: formatDateUtc(to) };
}

/** 聚合所需的场馆配置（只依赖容量相关字段，便于单测传入假数据） */
export interface VenueStatsVenueInput {
  courtCount: number;
  openHour: number;
  closeHour: number;
}

/** 聚合所需的预约行（最小字段集；userId 仅用于可选的去重人数统计） */
export interface VenueStatsBookingInput {
  date: string;
  startHour: number;
  endHour: number;
  courtNo: number;
  userId?: string;
}

export interface VenueStatsDay {
  date: string;
  hours: number;
  bookings: number;
  utilizationPct: number;
}

export interface VenueStatsHour {
  hour: number;
  hours: number;
  bookings: number;
  utilizationPct: number;
}

export interface VenueStatsCourt {
  courtNo: number;
  hours: number;
  bookings: number;
}

export interface VenueStatsTotals {
  bookings: number;
  hours: number;
  days: number;
  /** 预约数据带 userId 时才计算（纯函数保持简单） */
  distinctUsers?: number;
}

export interface VenueStats {
  from: string;
  to: string;
  days: number;
  courtCount: number;
  openHour: number;
  closeHour: number;
  /** 容量小时 = days × courtCount × (closeHour - openHour) */
  capacityHours: number;
  bookedHours: number;
  utilizationPct: number;
  totals: VenueStatsTotals;
  byDate: VenueStatsDay[];
  byHour: VenueStatsHour[];
  byCourt: VenueStatsCourt[];
}

/** computeVenueStats 的结果：在聚合数据上附带场馆标识/名称，供页面与导出命名使用 */
export type VenueStatsWithVenue = VenueStats & { venue: { id: string; name: string } };

/** 百分比保留 1 位小数；分母为 0 时记 0 */
function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

/**
 * 纯函数聚合场馆利用率（不查库，便于单测）。
 * 只统计 date 落在 [from, to] 内的预约；跨开放时段的预约在按时段统计中裁剪到开放时段。
 */
export function aggregateVenueStats(input: {
  venue: VenueStatsVenueInput;
  bookings: VenueStatsBookingInput[];
  from: string;
  to: string;
}): VenueStats {
  const range = normalizeRange(input.from, input.to);
  const fromTs = parseDateUtc(range.from) as number;
  const toTs = parseDateUtc(range.to) as number;
  const days = Math.round((toTs - fromTs) / MS_PER_DAY) + 1;

  const { courtCount, openHour, closeHour } = input.venue;
  const hourSpan = Math.max(0, closeHour - openHour);
  const capacityHours = days * courtCount * hourSpan;
  const dayCapacity = courtCount * hourSpan;

  const byDateMap = new Map<string, { hours: number; bookings: number }>();
  for (let i = 0; i < days; i++) {
    byDateMap.set(formatDateUtc(fromTs + i * MS_PER_DAY), { hours: 0, bookings: 0 });
  }
  const byHourMap = new Map<number, { hours: number; bookings: number }>();
  for (let h = openHour; h < closeHour; h++) byHourMap.set(h, { hours: 0, bookings: 0 });
  const byCourtMap = new Map<number, { hours: number; bookings: number }>();
  for (let c = 1; c <= courtCount; c++) byCourtMap.set(c, { hours: 0, bookings: 0 });

  let bookedHours = 0;
  let bookingCount = 0;
  const userIds = new Set<string>();
  let hasUserIds = false;

  for (const booking of input.bookings) {
    const ts = parseDateUtc(booking.date);
    if (ts === null || ts < fromTs || ts > toTs) continue;
    const hours = booking.endHour - booking.startHour;
    if (hours <= 0) continue;

    bookingCount += 1;
    bookedHours += hours;

    const day = byDateMap.get(formatDateUtc(ts));
    if (day) {
      day.hours += hours;
      day.bookings += 1;
    }

    const court = byCourtMap.get(booking.courtNo);
    if (court) {
      court.hours += hours;
      court.bookings += 1;
    }

    // 按时段：每个整点小时记 1 个场地小时，裁剪到开放时段内
    const start = Math.max(booking.startHour, openHour);
    const end = Math.min(booking.endHour, closeHour);
    for (let h = start; h < end; h++) {
      const slot = byHourMap.get(h);
      if (!slot) continue;
      slot.hours += 1;
      slot.bookings += 1;
    }

    if (booking.userId !== undefined) {
      hasUserIds = true;
      userIds.add(booking.userId);
    }
  }

  const byDate: VenueStatsDay[] = [...byDateMap.entries()].map(([date, v]) => ({
    date,
    hours: v.hours,
    bookings: v.bookings,
    utilizationPct: percent(v.hours, dayCapacity),
  }));
  const byHour: VenueStatsHour[] = [...byHourMap.entries()]
    .map(([hour, v]) => ({
      hour,
      hours: v.hours,
      bookings: v.bookings,
      // 该小时利用率 = 该小时已约场地数 / (场地数 × 天数)
      utilizationPct: percent(v.bookings, courtCount * days),
    }))
    .sort((a, b) => a.hour - b.hour);
  const byCourt: VenueStatsCourt[] = [...byCourtMap.entries()]
    .map(([courtNo, v]) => ({ courtNo, hours: v.hours, bookings: v.bookings }))
    .sort((a, b) => a.courtNo - b.courtNo);

  const totals: VenueStatsTotals = { bookings: bookingCount, hours: bookedHours, days };
  if (hasUserIds) totals.distinctUsers = userIds.size;

  return {
    from: range.from,
    to: range.to,
    days,
    courtCount,
    openHour,
    closeHour,
    capacityHours,
    bookedHours,
    utilizationPct: percent(bookedHours, capacityHours),
    totals,
    byDate,
    byHour,
    byCourt,
  };
}

/**
 * 查库计算某场馆的利用率统计。
 * 只取必要字段；场馆不存在返回 null（页面据此 notFound，API 据此 404）。
 */
export async function computeVenueStats(
  venueId: string,
  fromRaw?: string | null,
  toRaw?: string | null,
): Promise<VenueStatsWithVenue | null> {
  const venue = await db.venue.findUnique({
    where: { id: venueId },
    select: { id: true, name: true, courtCount: true, openHour: true, closeHour: true },
  });
  if (!venue) return null;

  const range = normalizeRange(fromRaw, toRaw);
  const bookings = await db.booking.findMany({
    where: { venueId, date: { gte: range.from, lte: range.to } },
    select: { date: true, startHour: true, endHour: true, courtNo: true, userId: true },
    orderBy: [{ date: 'asc' }, { startHour: 'asc' }],
  });

  const stats = aggregateVenueStats({
    venue: { courtCount: venue.courtCount, openHour: venue.openHour, closeHour: venue.closeHour },
    bookings,
    from: range.from,
    to: range.to,
  });
  return { ...stats, venue: { id: venue.id, name: venue.name } };
}
