// 场地排期：轮次串行推进（第 r 轮全部打完才进入第 r+1 轮），
// 同轮比赛按序占用 1..courtCount 号场地。
export interface CourtAssignment {
  round: number; // 1-based 全局轮次
  matchIndex: number; // 该轮内的比赛序号（从 0 开始）
  courtNo: number;
}

/**
 * 按「每轮场次数」分配场地。
 * 同轮场次数超过场地数时，场地号按 1..courtCount 循环复用：
 * 当前数据模型没有子轮次/时间片字段，无法表达「第二轮上场」，
 * 属于已知限制（后续增加 time slot 字段后，超出的场次可改为不分配场地）。
 */
export function assignCourts(waveSizes: number[], courtCount: number): CourtAssignment[] {
  const out: CourtAssignment[] = [];
  let round = 0;
  for (const size of waveSizes) {
    round += 1;
    for (let i = 0; i < size; i++) {
      out.push({ round, matchIndex: i, courtNo: courtCount > 0 ? (i % courtCount) + 1 : 1 });
    }
  }
  return out;
}

/**
 * 按「每轮实际比赛的原始序号」分配场地。
 * 淘汰赛首轮存在轮空（轮空场次不创建比赛）时 bracket index 不连续（如 6 人赛为 [1,3]），
 * 必须用显式映射逐场分配，不能假设序号是压缩后的 0..n-1，否则轮空会让后续场次场地号错位。
 * 超出一轮场地数的场次同样按 1..courtCount 循环复用（已知限制，见 assignCourts 注释）。
 */
export function assignCourtsByIndices(
  roundIndices: number[][],
  courtCount: number,
): CourtAssignment[] {
  const out: CourtAssignment[] = [];
  roundIndices.forEach((indices, r) => {
    indices.forEach((matchIndex, pos) => {
      out.push({
        round: r + 1,
        matchIndex,
        courtNo: courtCount > 0 ? (pos % courtCount) + 1 : 1,
      });
    });
  });
  return out;
}
