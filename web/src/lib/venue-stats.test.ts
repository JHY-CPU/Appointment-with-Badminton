import { describe, expect, it } from 'vitest';
import {
  aggregateVenueStats,
  defaultVenueStatsRange,
  MAX_RANGE_DAYS,
  normalizeRange,
  type VenueStatsRange,
} from './venue-stats';

const MS_PER_DAY = 86_400_000;

/** 测试用：UTC 时间戳（避免本地时区影响天数计算） */
function utc(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** 区间含首尾共多少天 */
function spanDays(range: VenueStatsRange): number {
  return (utc(range.to) - utc(range.from)) / MS_PER_DAY + 1;
}

/** 宽松断言：合法 YYYY-MM-DD */
function isDateStr(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value));
}

describe('normalizeRange 日期范围校验', () => {
  it('合法范围原样返回', () => {
    expect(normalizeRange('2026-03-01', '2026-03-31')).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
    });
  });

  it('缺失参数回退默认最近 30 天（含今天）', () => {
    const fallback = defaultVenueStatsRange();
    expect(normalizeRange(undefined, undefined)).toEqual(fallback);
    expect(normalizeRange(null, null)).toEqual(fallback);
    expect(normalizeRange('2026-03-01', undefined)).toEqual(fallback);
    expect(spanDays(fallback)).toBe(30);
    expect(isDateStr(fallback.from)).toBe(true);
    expect(isDateStr(fallback.to)).toBe(true);
  });

  it('非法格式 / 日历非法 / 顺序颠倒一律回退默认', () => {
    const fallback = defaultVenueStatsRange();
    expect(normalizeRange('2026/03/01', '2026-03-31')).toEqual(fallback);
    expect(normalizeRange('2026-02-30', '2026-03-31')).toEqual(fallback); // 2 月没有 30 号
    expect(normalizeRange('2026-03-31', '2026-03-01')).toEqual(fallback); // from > to
    expect(normalizeRange('abc', 'def')).toEqual(fallback);
  });

  it('窗口上限 180 天：恰好 180 天合法，超过回退默认', () => {
    const from = '2026-01-01';
    const lastValid = new Date(utc(from) + (MAX_RANGE_DAYS - 1) * MS_PER_DAY)
      .toISOString()
      .slice(0, 10);
    const firstInvalid = new Date(utc(from) + MAX_RANGE_DAYS * MS_PER_DAY)
      .toISOString()
      .slice(0, 10);

    expect(normalizeRange(from, lastValid)).toEqual({ from, to: lastValid });
    expect(spanDays(normalizeRange(from, lastValid))).toBe(MAX_RANGE_DAYS);
    expect(normalizeRange(from, firstInvalid)).toEqual(defaultVenueStatsRange());
  });
});

describe('aggregateVenueStats 聚合口径', () => {
  const venue = { courtCount: 2, openHour: 7, closeHour: 22 }; // 每日开放 15 小时

  it('空预约：容量正确、所有维度补零', () => {
    const stats = aggregateVenueStats({
      venue,
      bookings: [],
      from: '2026-03-01',
      to: '2026-03-03',
    });

    expect(stats.days).toBe(3);
    expect(stats.capacityHours).toBe(3 * 2 * 15); // 90
    expect(stats.bookedHours).toBe(0);
    expect(stats.utilizationPct).toBe(0);
    expect(stats.totals).toEqual({ bookings: 0, hours: 0, days: 3 });

    expect(stats.byDate.map((d) => d.date)).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
    ]);
    expect(stats.byDate.every((d) => d.hours === 0 && d.bookings === 0 && d.utilizationPct === 0)).toBe(true);

    expect(stats.byHour).toHaveLength(15);
    expect(stats.byHour[0]).toEqual({ hour: 7, hours: 0, bookings: 0, utilizationPct: 0 });
    expect(stats.byHour[14]).toEqual({ hour: 21, hours: 0, bookings: 0, utilizationPct: 0 });

    expect(stats.byCourt).toEqual([
      { courtNo: 1, hours: 0, bookings: 0 },
      { courtNo: 2, hours: 0, bookings: 0 },
    ]);
  });

  it('跨多天：按日期补零全覆盖，利用率保留 1 位小数', () => {
    const stats = aggregateVenueStats({
      venue,
      bookings: [
        { date: '2026-03-01', startHour: 8, endHour: 10, courtNo: 1 },
        { date: '2026-03-03', startHour: 18, endHour: 21, courtNo: 2 },
      ],
      from: '2026-03-01',
      to: '2026-03-07',
    });

    expect(stats.days).toBe(7);
    expect(stats.capacityHours).toBe(7 * 2 * 15); // 210
    expect(stats.bookedHours).toBe(5);
    expect(stats.utilizationPct).toBe(2.4); // 5 / 210 = 2.3809…
    expect(stats.totals).toMatchObject({ bookings: 2, hours: 5, days: 7 });

    expect(stats.byDate).toHaveLength(7);
    expect(stats.byDate.map((d) => d.date)).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
    ]);
    // 单日容量 = 2 × 15 = 30：2h → 6.7%，补零日 0
    expect(stats.byDate[0]).toMatchObject({ hours: 2, bookings: 1, utilizationPct: 6.7 });
    expect(stats.byDate[1]).toEqual({ date: '2026-03-02', hours: 0, bookings: 0, utilizationPct: 0 });
    expect(stats.byDate[2]).toMatchObject({ hours: 3, bookings: 1, utilizationPct: 10 });
  });

  it('单日多时段：按时段统计跨时段覆盖，按场地分别累计', () => {
    const stats = aggregateVenueStats({
      venue: { courtCount: 3, openHour: 7, closeHour: 22 },
      bookings: [
        { date: '2026-03-05', startHour: 18, endHour: 20, courtNo: 1 },
        { date: '2026-03-05', startHour: 19, endHour: 21, courtNo: 3 },
      ],
      from: '2026-03-05',
      to: '2026-03-05',
    });

    expect(stats.days).toBe(1);
    expect(stats.capacityHours).toBe(45); // 3 × 15
    expect(stats.bookedHours).toBe(4);
    expect(stats.utilizationPct).toBe(8.9); // 4 / 45 = 8.888…

    const hour = (h: number) => stats.byHour.find((slot) => slot.hour === h);
    expect(hour(17)).toMatchObject({ hours: 0, bookings: 0, utilizationPct: 0 });
    expect(hour(18)).toMatchObject({ hours: 1, bookings: 1, utilizationPct: 33.3 }); // 1 / (3×1)
    expect(hour(19)).toMatchObject({ hours: 2, bookings: 2, utilizationPct: 66.7 }); // 2 / 3
    expect(hour(20)).toMatchObject({ hours: 1, bookings: 1, utilizationPct: 33.3 });
    expect(hour(21)).toMatchObject({ hours: 0, bookings: 0, utilizationPct: 0 });

    expect(stats.byCourt).toEqual([
      { courtNo: 1, hours: 2, bookings: 1 },
      { courtNo: 2, hours: 0, bookings: 0 },
      { courtNo: 3, hours: 2, bookings: 1 },
    ]);
  });

  it('利用率四舍五入到 1 位小数：30 小时容量里约 1 小时 → 3.3', () => {
    const stats = aggregateVenueStats({
      venue: { courtCount: 2, openHour: 7, closeHour: 22 },
      bookings: [{ date: '2026-03-05', startHour: 9, endHour: 10, courtNo: 1 }],
      from: '2026-03-05',
      to: '2026-03-05',
    });
    expect(stats.capacityHours).toBe(30);
    expect(stats.utilizationPct).toBe(3.3);
  });

  it('只看区间内预约；跨开放时段的部分在按时段统计中裁剪', () => {
    const stats = aggregateVenueStats({
      venue: { courtCount: 1, openHour: 7, closeHour: 22 },
      bookings: [
        // 区间内，但开始早于开放时间：时长仍按 3h 计，按时段只覆盖 7、8 点
        { date: '2026-03-05', startHour: 6, endHour: 9, courtNo: 1 },
        // 区间外：忽略
        { date: '2026-03-10', startHour: 10, endHour: 11, courtNo: 1 },
      ],
      from: '2026-03-05',
      to: '2026-03-05',
    });

    expect(stats.totals.bookings).toBe(1);
    expect(stats.bookedHours).toBe(3);
    const covered = stats.byHour.filter((slot) => slot.bookings > 0).map((slot) => slot.hour);
    expect(covered).toEqual([7, 8]);
  });

  it('预约带 userId 时统计去重人数，不带时省略该字段', () => {
    const withUsers = aggregateVenueStats({
      venue,
      bookings: [
        { date: '2026-03-05', startHour: 9, endHour: 10, courtNo: 1, userId: 'u1' },
        { date: '2026-03-05', startHour: 10, endHour: 11, courtNo: 1, userId: 'u1' },
        { date: '2026-03-05', startHour: 10, endHour: 11, courtNo: 2, userId: 'u2' },
      ],
      from: '2026-03-05',
      to: '2026-03-05',
    });
    expect(withUsers.totals).toMatchObject({ bookings: 3, hours: 3, days: 1, distinctUsers: 2 });

    const withoutUsers = aggregateVenueStats({
      venue,
      bookings: [{ date: '2026-03-05', startHour: 9, endHour: 10, courtNo: 1 }],
      from: '2026-03-05',
      to: '2026-03-05',
    });
    expect(withoutUsers.totals.distinctUsers).toBeUndefined();
  });
});
