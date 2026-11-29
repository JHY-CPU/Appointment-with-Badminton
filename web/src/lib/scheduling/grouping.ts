// 分组与出线排位

/** 蛇形分组：种子 0..n-1 依次按 S 形分入 groupCount 个组。
 * 例：8 人 2 组 → A=[0,2,5,7], B=[1,3,4,6]（1/2 号种子不同组，3/4 号不同组） */
export function snakeGroups(teamCount: number, groupCount: number): number[][] {
  const groups: number[][] = Array.from({ length: groupCount }, () => []);
  for (let i = 0; i < teamCount; i++) {
    const row = Math.floor(i / groupCount);
    const col = row % 2 === 0 ? i % groupCount : groupCount - 1 - (i % groupCount);
    groups[col].push(i);
  }
  return groups;
}

export interface QualifierRef {
  groupIndex: number;
  rank: number; // 组内名次（1 = 第一名）
}

/**
 * 出线队伍的种子排位（用于小组赛后生成淘汰赛对阵）。
 * 按组序填充：种子 1..Q 依次对应 rank1 的各组、rank2 的各组……
 * 性质：淘汰赛首轮镜像配对 (s, Q+1-s) 在组数为偶数时必然跨组；
 * 组数为奇数时改用蛇形填充避免同组内战。
 */
export function qualifierSeedOrder(groupCount: number, advancePerGroup: number): QualifierRef[] {
  const out: QualifierRef[] = [];
  const snake = groupCount % 2 === 1;
  for (let s = 1; s <= groupCount * advancePerGroup; s++) {
    const rank = Math.floor((s - 1) / groupCount) + 1;
    const pos = (s - 1) % groupCount;
    const groupIndex = snake && rank % 2 === 0 ? groupCount - 1 - pos : pos;
    out.push({ groupIndex, rank });
  }
  return out;
}
