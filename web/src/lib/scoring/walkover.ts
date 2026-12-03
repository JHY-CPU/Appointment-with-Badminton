// 弃权（WALKOVER）计分口径：与逐分回放解耦。
// 判负/弃权一方没有逐分记录（scoreLog 为空），但排名/积分榜仍需要局分与得分。
// 按 BWF 惯例，弃权方每局 0 分，胜方按所用规则的常规制胜分记满：
//   BWF_15 → 15-0 × 2 局；BWF_21 → 21-0 × 2 局（三局两胜 = 2 局）。
// 这样弃权场次能正常计入净胜局/净胜分，避免出现「赢了却没有任何局分」的空洞数据。
import type { ScoringRules } from './rules';
import type { CompletedGame } from './engine';

/** 弃权比赛的规则常规比分（homeWon = 主队是否获胜） */
export function walkoverGames(rules: ScoringRules, homeWon: boolean): CompletedGame[] {
  const winScore = rules.pointsPerGame;
  const winner = homeWon ? 'home' : 'away';
  const games: CompletedGame[] = [];
  for (let i = 0; i < rules.gamesToWin; i++) {
    games.push({
      a: homeWon ? winScore : 0,
      b: homeWon ? 0 : winScore,
      winner,
    });
  }
  return games;
}
