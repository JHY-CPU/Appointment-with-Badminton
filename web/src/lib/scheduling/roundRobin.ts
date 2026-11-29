// 循环赛编排：贝格尔编排法（circle method）。
// 保证任意两队恰交手一次；奇数队自动轮空。
export type Pairing = [number, number | null]; // 队伍下标；null 表示轮空

export function roundRobinRounds(teamCount: number): Pairing[][] {
  if (teamCount < 2) return [];
  const hasBye = teamCount % 2 === 1;
  const m = teamCount + (hasBye ? 1 : 0); // 虚拟偶数队
  const slots: (number | null)[] = Array.from({ length: m }, (_, i) =>
    i < teamCount ? i : null,
  );

  const rounds: Pairing[][] = [];
  for (let r = 0; r < m - 1; r++) {
    const pairs: Pairing[] = [];
    for (let i = 0; i < m / 2; i++) {
      const a = slots[i];
      const b = slots[m - 1 - i];
      if (a !== null && b !== null) pairs.push([a, b]);
    }
    rounds.push(pairs);
    // 旋转：固定首位，其余循环右移一位
    const rest = slots.slice(1);
    rest.unshift(rest.pop()!);
    for (let i = 0; i < rest.length; i++) slots[i + 1] = rest[i];
  }
  return rounds;
}

/** 多组循环按轮次并行合并成波次（不同组之间无选手冲突，可同轮进行） */
export function interleaveGroupRounds(groupRounds: Pairing[][][]): {
  groupIndex: number;
  pair: Pairing;
}[][] {
  const maxLen = Math.max(0, ...groupRounds.map((g) => g.length));
  const waves: { groupIndex: number; pair: Pairing }[][] = [];
  for (let r = 0; r < maxLen; r++) {
    const wave: { groupIndex: number; pair: Pairing }[] = [];
    groupRounds.forEach((rounds, gi) => {
      if (r < rounds.length) rounds[r].forEach((pair) => wave.push({ groupIndex: gi, pair }));
    });
    waves.push(wave);
  }
  return waves;
}
