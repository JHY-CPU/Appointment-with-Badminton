import { describe, expect, it } from 'vitest';
import {
  RECURRING_MAX_DAYS,
  clampWaitlistCounts,
  recurringDateWindow,
  recurringDatesForWeekday,
  toDateStr,
  todayStr,
} from './booking';

const bounds = { courtCount: 3, openHour: 7, closeHour: 22 };

describe('候补看板计数区间夹取 clampWaitlistCounts', () => {
  it('正常区间按小时展开', () => {
    expect(clampWaitlistCounts([{ courtNo: 2, startHour: 9, endHour: 11 }], bounds)).toEqual([
      { courtNo: 2, startHour: 9, count: 1 },
      { courtNo: 2, startHour: 10, count: 1 },
    ]);
  });

  it('时段夹取到开放时段内（提前 / 超晚都不放大）', () => {
    expect(clampWaitlistCounts([{ courtNo: 1, startHour: 5, endHour: 9 }], bounds)).toEqual([
      { courtNo: 1, startHour: 7, count: 1 },
      { courtNo: 1, startHour: 8, count: 1 },
    ]);
    expect(clampWaitlistCounts([{ courtNo: 1, startHour: 20, endHour: 26 }], bounds)).toEqual([
      { courtNo: 1, startHour: 20, count: 1 },
      { courtNo: 1, startHour: 21, count: 1 },
    ]);
  });

  it('越界场地号 / 非法时段脏数据直接跳过', () => {
    const rows = clampWaitlistCounts(
      [
        { courtNo: 0, startHour: 9, endHour: 10 },
        { courtNo: 4, startHour: 9, endHour: 10 },
        { courtNo: 1, startHour: 9.5, endHour: 11 },
        { courtNo: 1, startHour: 9, endHour: Number.NaN },
        { courtNo: 1, startHour: 12, endHour: 12 },
        { courtNo: 1, startHour: 10, endHour: 11 },
      ],
      bounds,
    );
    expect(rows).toEqual([{ courtNo: 1, startHour: 10, count: 1 }]);
  });

  it('同一格多人排队累加计数', () => {
    const rows = clampWaitlistCounts(
      [
        { courtNo: 3, startHour: 18, endHour: 20 },
        { courtNo: 3, startHour: 19, endHour: 20 },
      ],
      bounds,
    );
    expect(rows.find((r) => r.courtNo === 3 && r.startHour === 19)?.count).toBe(2);
    expect(rows.find((r) => r.courtNo === 3 && r.startHour === 18)?.count).toBe(1);
  });

  it('脏数据超大区间也不会放大响应体（格子数有上界）', () => {
    const rows = clampWaitlistCounts([{ courtNo: 1, startHour: -1000, endHour: 1000 }], bounds);
    expect(rows.length).toBe(bounds.closeHour - bounds.openHour);
    expect(Math.max(...rows.map((r) => r.startHour))).toBe(bounds.closeHour - 1);
    expect(rows.length).toBeLessThanOrEqual(bounds.courtCount * (bounds.closeHour - bounds.openHour));
  });
});

describe('周期预约学期窗口 recurringDateWindow', () => {
  it('RECURRING_MAX_DAYS 配置合法（默认约一个学期）', () => {
    expect(Number.isInteger(RECURRING_MAX_DAYS)).toBe(true);
    expect(RECURRING_MAX_DAYS).toBeGreaterThanOrEqual(7);
    expect(RECURRING_MAX_DAYS).toBeLessThanOrEqual(366);
  });

  it('窗口从今天开始、到今天 + RECURRING_MAX_DAYS 天', () => {
    const win = recurringDateWindow();
    expect(win.start).toBe(todayStr());
    const expectedEnd = new Date();
    expectedEnd.setHours(0, 0, 0, 0);
    expectedEnd.setDate(expectedEnd.getDate() + RECURRING_MAX_DAYS);
    expect(win.end).toBe(toDateStr(expectedEnd));
    expect(win.end > win.start).toBe(true);
  });
});

describe('周期预约逐周日期 recurringDatesForWeekday', () => {
  it('从下一个指定 weekday 起连续 weeks 周（今天同 weekday 从下周开始）', () => {
    const weeks = 4;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let weekday = 0; weekday < 7; weekday++) {
      const dates = recurringDatesForWeekday(weekday, weeks);
      expect(dates).toHaveLength(weeks);
      const first = new Date(`${dates[0]}T00:00:00`);
      expect(first.getDay()).toBe(weekday);
      const expectedDiff = weekday === today.getDay() ? 7 : (weekday - today.getDay() + 7) % 7;
      expect(Math.round((first.getTime() - today.getTime()) / 86_400_000)).toBe(expectedDiff);
      for (let i = 1; i < dates.length; i++) {
        const prev = new Date(`${dates[i - 1]}T00:00:00`);
        const cur = new Date(`${dates[i]}T00:00:00`);
        expect(Math.round((cur.getTime() - prev.getTime()) / 86_400_000)).toBe(7);
      }
    }
  });
});
