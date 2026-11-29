import { describe, expect, it } from 'vitest';
import { interleaveGroupRounds, roundRobinRounds } from './roundRobin';

function allPairsUnique(rounds: ReturnType<typeof roundRobinRounds>): boolean {
  const seen = new Set<string>();
  for (const round of rounds) {
    for (const [a, b] of round) {
      const key = a < (b as number) ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) return false;
      seen.add(key);
    }
  }
  return true;
}

describe('循环赛编排（贝格尔编排法）', () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 12])('%d 队：任意两队恰交手一次', (n) => {
    const rounds = roundRobinRounds(n);
    expect(allPairsUnique(rounds)).toBe(true);
    const expectedPairs = (n * (n - 1)) / 2;
    const total = rounds.reduce((s, r) => s + r.length, 0);
    expect(total).toBe(expectedPairs);
  });

  it.each([4, 6, 8])('偶数 %d 队：轮数 = n-1，每轮无轮空', (n) => {
    const rounds = roundRobinRounds(n);
    expect(rounds).toHaveLength(n - 1);
    rounds.forEach((r) => expect(r).toHaveLength(n / 2));
  });

  it.each([3, 5, 7])('奇数 %d 队：轮数 = n，每轮恰一队轮空且每队轮空次数均等', (n) => {
    const rounds = roundRobinRounds(n);
    expect(rounds).toHaveLength(n);
    const byeCount = new Map<number, number>();
    rounds.forEach((r) => {
      expect(r).toHaveLength((n - 1) / 2);
      // 每轮恰好有一队未上场
      const playing = new Set(r.flat() as number[]);
      expect(playing.size).toBe(n - 1);
      for (let i = 0; i < n; i++) if (!playing.has(i)) byeCount.set(i, (byeCount.get(i) ?? 0) + 1);
    });
    expect(byeCount.size).toBe(n);
    byeCount.forEach((v) => expect(v).toBe(1));
  });

  it('单队/零队不生成轮次', () => {
    expect(roundRobinRounds(0)).toEqual([]);
    expect(roundRobinRounds(1)).toEqual([]);
  });
});

describe('多组轮次合并', () => {
  it('按轮次并行交错，同轮无队伍冲突', () => {
    const gA = roundRobinRounds(3); // 3 队 → 3 轮
    const gB = roundRobinRounds(4); // 4 队 → 3 轮
    // B 组下标 +100 避免与 A 组队伍编号重叠
    const gBoff = gB.map((r) => r.map(([a, b]) => [a + 100, b === null ? null : b + 100]) as typeof r);
    const waves = interleaveGroupRounds([gA, gBoff]);
    expect(waves).toHaveLength(3);
    waves.forEach((wave) => {
      const seen = new Set<number>();
      wave.forEach(({ pair }) => {
        pair.forEach((t) => {
          if (t !== null) {
            expect(seen.has(t)).toBe(false);
            seen.add(t);
          }
        });
      });
    });
  });
});
