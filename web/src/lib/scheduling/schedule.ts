// 场地排期：轮次串行推进（第 r 轮全部打完才进入第 r+1 轮），
// 同轮比赛按序占用 1..courtCount 号场地。简单、公平、适合业余赛事。
export interface CourtAssignment {
  round: number; // 1-based 全局轮次
  matchIndex: number;
  courtNo: number;
}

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
