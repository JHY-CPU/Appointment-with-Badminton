// 排名计算：胜场 →（两队同分时）相互交手 → 净胜局 → 净胜分（仍相同按种子序稳定排序）。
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

/** 一场比赛的胜者：判负按 winnerTeamId，否则按赢下的局数（与下面的胜负累计口径一致） */
function winnerOf(m: StandingsInput['matches'][number]): string | null {
  const walkover = m.status === 'WALKOVER' || (m.games.length === 0 && !!m.winnerTeamId);
  if (walkover) return m.winnerTeamId ?? null;
  const homeGames = m.games.filter((g) => g.winner === 'home').length;
  return homeGames > m.games.length - homeGames ? m.homeTeamId : m.awayTeamId;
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

  // 两队胜场数相同、且只有这两队同为该胜场数时，相互交手的胜者排名靠前（BWF 循环赛规则）；
  // 三队及以上同分（可能循环互胜）没有统一的交手结论，仍按净胜局、净胜分排序。
  const teamsWithWins = new Map<number, number>();
  for (const row of list) teamsWithWins.set(row.wins, (teamsWithWins.get(row.wins) ?? 0) + 1);
  const beaten = new Map<string, Set<string>>(); // 胜者 → 它击败过的对手
  for (const m of input.matches) {
    const winnerId = winnerOf(m);
    if (!winnerId) continue;
    const loserId = winnerId === m.homeTeamId ? m.awayTeamId : m.homeTeamId;
    if (!beaten.has(winnerId)) beaten.set(winnerId, new Set());
    beaten.get(winnerId)?.add(loserId);
  }
  const headToHead = (a: StandingRow, b: StandingRow): number => {
    if (a.wins !== b.wins || teamsWithWins.get(a.wins) !== 2) return 0;
    if (beaten.get(a.teamId)?.has(b.teamId)) return -1;
    if (beaten.get(b.teamId)?.has(a.teamId)) return 1;
    return 0;
  };

  list.sort(
    (a, b) =>
      b.wins - a.wins ||
      headToHead(a, b) ||
      b.gamesWon - b.gamesLost - (a.gamesWon - a.gamesLost) ||
      b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst) ||
      (seedIndex.get(a.teamId) ?? 0) - (seedIndex.get(b.teamId) ?? 0),
  );
  list.forEach((row, i) => {
    row.rank = i + 1;
  });
  return list;
}
