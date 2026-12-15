import { describe, expect, it } from 'vitest';
import { semesterLabel, semesterStart } from './report';

describe('学期划分', () => {
  it('3-7 月属于春季学期，从 3 月 1 日开始', () => {
    expect(semesterStart(new Date(2027, 2, 1))).toEqual(new Date(2027, 2, 1));
    expect(semesterStart(new Date(2027, 4, 15))).toEqual(new Date(2027, 2, 1));
    expect(semesterLabel(new Date(2027, 4, 15))).toBe('2027 春季学期');
  });

  it('8-12 月属于秋季学期，从 8 月 1 日开始', () => {
    expect(semesterStart(new Date(2026, 7, 10))).toEqual(new Date(2026, 7, 1));
    expect(semesterStart(new Date(2026, 11, 12))).toEqual(new Date(2026, 7, 1));
    expect(semesterLabel(new Date(2026, 11, 12))).toBe('2026 秋季学期');
  });

  it('1、2 月是寒假，仍属于上一年的秋季学期', () => {
    // 以前 2 月被算成「今年春季学期」，起点是还没到的 3 月 1 日，报告是空的
    expect(semesterStart(new Date(2027, 1, 10))).toEqual(new Date(2026, 7, 1));
    expect(semesterLabel(new Date(2027, 1, 10))).toBe('2026 秋季学期');
    expect(semesterStart(new Date(2027, 0, 5))).toEqual(new Date(2026, 7, 1));
    expect(semesterLabel(new Date(2027, 0, 5))).toBe('2026 秋季学期');
  });

  it('任何月份的学期起点都不晚于当前时间', () => {
    for (let month = 0; month < 12; month += 1) {
      const now = new Date(2027, month, 15);
      expect(semesterStart(now).getTime()).toBeLessThanOrEqual(now.getTime());
    }
  });
});
