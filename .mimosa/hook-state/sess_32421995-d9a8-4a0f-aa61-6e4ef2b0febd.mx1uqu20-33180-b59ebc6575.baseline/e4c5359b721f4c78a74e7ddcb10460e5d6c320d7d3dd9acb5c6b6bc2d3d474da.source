import { describe, expect, it } from 'vitest';
import { qualifierSeedOrder, snakeGroups } from './grouping';
import { buildBracket } from './knockout';

describe('蛇形分组', () => {
  it('8 人 2 组：相邻种子分属不同组（标准蛇形）', () => {
    const groups = snakeGroups(8, 2);
    expect(groups[0]).toEqual([0, 3, 4, 7]);
    expect(groups[1]).toEqual([1, 2, 5, 6]);
  });

  it('不重不漏覆盖全部种子', () => {
    const groups = snakeGroups(12, 4);
    const all = groups.flat().sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(groups.map((g) => g.length)).toEqual([3, 3, 3, 3]);
  });
});

describe('出线排位（qualifierSeedOrder）', () => {
  // 用真实对阵表验证：首轮镜像配对 (s, size+1-s) 不得同组
  function expectNoSameGroupFirstRound(groupCount: number, advance: number) {
    const q = groupCount * advance;
    const order = qualifierSeedOrder(groupCount, advance);
    expect(order).toHaveLength(q);
    const bracket = buildBracket(q);
    bracket.rounds[0].forEach((m) => {
      const seeds = [m.home, m.away]
        .filter((s) => s.type === 'seed')
        .map((s) => (s as { seed: number }).seed)
        .filter((s) => s <= q);
      if (seeds.length === 2) {
        const a = order[seeds[0] - 1];
        const b = order[seeds[1] - 1];
        expect(`${a.groupIndex}#${a.rank}`).not.toBe(`${b.groupIndex}#${b.rank}`);
        expect(a.groupIndex).not.toBe(b.groupIndex);
      }
    });
  }

  it('4 组取 2（最常见：16 强 → 8 强）首轮无同组内战', () => {
    expectNoSameGroupFirstRound(4, 2);
  });

  it('3 组取 2 首轮无同组内战', () => {
    expectNoSameGroupFirstRound(3, 2);
  });

  it('2 组取 1 / 2 组取 2 首轮无同组内战', () => {
    expectNoSameGroupFirstRound(2, 1);
    expectNoSameGroupFirstRound(2, 2);
  });
});
