// 排名计算：胜场 → 净胜局 → 净胜分（平分时按种子序稳定排序）。
// TODO: 后续可加同分组内交手关系（head-to-head）作为更严格的 tiebreak。
import type { CompletedGame } from '@/lib/scoring/engine';

export interface StandingsInput {
  teamIds: string[]; // 组内队伍，按种子序
  matches: {
    homeTeamId: string;
    awayTeamId: string;
    games: CompletedGame[];
    /** 判负/弃权时的胜者队伍（WALKOVER 没有逐分记录，不能用 games 判胜负） */
    winnerTeamId?: string | null;
    /** 比赛状态：WALKOVER 时按 winnerTeamId 判定胜负 */
    status?: string;
  }[];
}

export interface StandingRow {
  teamId: string;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  gamesWon: number;
  gamesLost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export function computeStandings(input: StandingsInput): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  input.teamIds.forEach((id) => {
    rows.set(id, {
      teamId: id,
      rank: 0,
      played: 0,
      wins: 0,
      losses: 0,
      gamesWon: 0,
      gamesLost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
    });
  });

  for (const m of input.matches) {
    const home = rows.get(m.homeTeamId);
    const away = rows.get(m.awayTeamId);
    if (!home || !away) continue;
    home.played += 1;
    away.played += 1;
    for (const g of m.games) {
      const hw = g.winner === 'home';
      home.gamesWon += hw ? 1 : 0;
      home.gamesLost += hw ? 0 : 1;
      away.gamesWon += hw ? 0 : 1;
      away.gamesLost += hw ? 1 : 0;
      home.pointsFor += g.a;
      home.pointsAgainst += g.b;
      away.pointsFor += g.b;
      away.pointsAgainst += g.a;
    }
    // 判负（WALKOVER）没有逐分记录（scoreLog 为空），按 winnerTeamId 判定胜负；
    // 兼容「无比分但已有胜者」的历史数据。局分/得分仍按实际 games 累加，
    // 弃权是否补记 21-0（或 15-0）待产品确认，暂不虚构比分。
    const walkover = m.status === 'WALKOVER' || (m.games.length === 0 && !!m.winnerTeamId);
    if (walkover) {
      if (m.winnerTeamId === m.homeTeamId) {
        home.wins += 1;
        away.losses += 1;
      } else {
        away.wins += 1;
        home.losses += 1;
      }
      continue;
    }
    const homeWin = m.games.filter((g) => g.winner === 'home').length > m.games.filter((g) => g.winner === 'away').length;
    if (homeWin) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
  }

  const seedIndex = new Map(input.teamIds.map((id, i) => [id, i]));
  const list = [...rows.values()];
  list.sort(
    (a, b) =>
      b.wins - a.wins ||
      b.gamesWon - b.gamesLost - (a.gamesWon - a.gamesLost) ||
      b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst) ||
      (seedIndex.get(a.teamId) ?? 0) - (seedIndex.get(b.teamId) ?? 0),
  );
  list.forEach((row, i) => {
    row.rank = i + 1;
  });
  return list;
}
