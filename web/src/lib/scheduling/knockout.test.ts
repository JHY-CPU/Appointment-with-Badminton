import { describe, expect, it } from 'vitest';
import { buildBracket, nextPowerOfTwo, seedOrder } from './knockout';

describe('淘汰赛对阵表', () => {
  it('经典 8 人种子排位', () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
  });

  it.each([5, 6, 7, 8, 9, 12, 13])('%d 人：无一场同时双轮空，轮次结构正确', (n) => {
    const size = nextPowerOfTwo(n);
    const bracket = buildBracket(n);
    expect(bracket.size).toBe(size);
    expect(bracket.rounds).toHaveLength(Math.log2(size));
    // 首轮每场至多一个轮空
    bracket.rounds[0].forEach((m) => {
      const isSeed = (x: typeof m.home) => x.type === 'seed';
      if (isSeed(m.home) && isSeed(m.away)) {
        expect(m.home.bye && m.away.bye).toBe(false);
      }
    });
    // 每轮场次减半
    bracket.rounds.forEach((r, i) => expect(r).toHaveLength(size / 2 ** (i + 1)));
    expect(bracket.rounds.at(-1)).toHaveLength(1);
  });

  it('1、2 号种子位于不同半区（只在决赛相遇）', () => {
    for (const n of [4, 5, 8, 12, 16]) {
      const bracket = buildBracket(n);
      const half = bracket.size / 2;
      const order = seedOrder(bracket.size);
      const pos1 = order.indexOf(1);
      const pos2 = order.indexOf(2);
      expect(pos1 < half).not.toBe(pos2 < half);
      void bracket.rounds;
    }
  });

  it('轮空位是镜像高种子位：1、2 号种子首轮轮空直接晋级', () => {
    const bracket = buildBracket(6);
    const byes = bracket.rounds[0].flatMap((m) =>
      [m.home, m.away].filter((s) => s.type === 'seed' && s.bye).map((s) => (s as { seed: number }).seed),
    );
    expect(byes.sort()).toEqual([7, 8]); // 轮空的是种子位 7、8（不存在的队伍）
    // 种子 1 对阵种子位 8（轮空），种子 2 对阵种子位 7（轮空）→ 1、2 号轮空晋级
    expect(bracket.rounds[0][0]).toMatchObject({
      home: { seed: 1, bye: false },
      away: { seed: 8, bye: true },
    });
    expect(bracket.rounds[0][2]).toMatchObject({
      home: { seed: 2, bye: false },
      away: { seed: 7, bye: true },
    });
  });
});
