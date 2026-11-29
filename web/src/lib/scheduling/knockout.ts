// 淘汰赛对阵生成：标准种子排位 + 轮空分布。
// 性质：1、2 号种子只在决赛相遇；种子 s 的对手是镜像位 size+1-s；
// 任一场比赛至多一个轮空（top seeds 拿轮空）。
export interface SlotSeed {
  type: 'seed';
  seed: number; // 1-based 种子序号；> teamCount 表示轮空位
  bye: boolean;
}
export interface SlotPrev {
  type: 'prev';
  round: number; // 上一轮（0-based）
  index: number; // 上一轮第几场
}
export type SlotRef = SlotSeed | SlotPrev;

export interface BracketMatch {
  round: number; // 0-based
  index: number;
  home: SlotRef;
  away: SlotRef;
}

export interface Bracket {
  size: number; // 2^k 对阵表容量
  rounds: BracketMatch[][];
}

/** 经典种子排位序列：size=8 → [1,8,4,5,2,7,3,6] */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const span = order.length * 2 + 1;
    const next: number[] = [];
    for (const s of order) {
      next.push(s);
      next.push(span - s);
    }
    order = next;
  }
  return order;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return Math.max(p, 2);
}

export function buildBracket(teamCount: number): Bracket {
  const size = nextPowerOfTwo(teamCount);
  const order = seedOrder(size);
  const rounds: BracketMatch[][] = [];

  const first: BracketMatch[] = [];
  for (let i = 0; i < size / 2; i++) {
    const s1 = order[2 * i];
    const s2 = order[2 * i + 1];
    first.push({
      round: 0,
      index: i,
      home: { type: 'seed', seed: s1, bye: s1 > teamCount },
      away: { type: 'seed', seed: s2, bye: s2 > teamCount },
    });
  }
  rounds.push(first);

  let prev = first;
  while (prev.length > 1) {
    const cur: BracketMatch[] = [];
    for (let j = 0; j < prev.length / 2; j++) {
      cur.push({
        round: rounds.length,
        index: j,
        home: { type: 'prev', round: rounds.length - 1, index: 2 * j },
        away: { type: 'prev', round: rounds.length - 1, index: 2 * j + 1 },
      });
    }
    rounds.push(cur);
    prev = cur;
  }
  return { size, rounds };
}
