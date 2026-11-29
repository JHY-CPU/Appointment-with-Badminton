// 积分榜：参考世界羽联的分榜模式
// 总榜（个人全部战绩，胜场→净胜局→净胜分）+ 单打 / 双打组合（按组合为单位）/ 团体（按代表队）
import { db } from '@/lib/db';
import { getRules } from '@/lib/scoring/rules';
import { parseScoreLog, replayMatch } from '@/lib/scoring/engine';

export interface RankingRow {
  key: string;
  name: string;
  subName?: string; // 双打第二人
  linkUserIds: string[]; // 可跳转个人主页的用户
  wins: number;
  losses: number;
  played: number;
  winRate: number;
  gamesWon?: number;
  gamesLost?: number;
  pointsFor?: number;
  pointsAgainst?: number;
}

/** 总榜（兼容旧接口）：全部完赛场次按个人累计，排序 胜场→净胜局→净胜分 */
export async function computeLeaderboard(limit = 50): Promise<RankingRow[]> {
  const matches = await db.match.findMany({
    where: {
      status: { in: ['FINISHED', 'WALKOVER'] },
      winnerTeamId: { not: null },
      homeTeamId: { not: null },
      awayTeamId: { not: null },
    },
    include: {
      homeTeam: { select: { id: true, player1Id: true, player2Id: true } },
      awayTeam: { select: { id: true, player1Id: true, player2Id: true } },
      tournament: { select: { rulesId: true } },
    },
  });

  interface Row {
    wins: number;
    losses: number;
    played: number;
    gamesWon: number;
    gamesLost: number;
    pointsFor: number;
    pointsAgainst: number;
  }
  const stats = new Map<string, Row>();
  const entry = (id: string): Row => {
    let r = stats.get(id);
    if (!r) {
      r = { wins: 0, losses: 0, played: 0, gamesWon: 0, gamesLost: 0, pointsFor: 0, pointsAgainst: 0 };
      stats.set(id, r);
    }
    return r;
  };

  for (const m of matches) {
    const homeWon = m.winnerTeamId === m.homeTeamId;
    const homeIds = m.homeTeam
      ? [m.homeTeam.player1Id, m.homeTeam.player2Id].filter((x): x is string => Boolean(x))
      : [];
    const awayIds = m.awayTeam
      ? [m.awayTeam.player1Id, m.awayTeam.player2Id].filter((x): x is string => Boolean(x))
      : [];
    const rules = getRules(m.tournament.rulesId);
    const games = replayMatch(parseScoreLog(m.scoreLog), rules).games;
    for (const id of homeIds) {
      const r = entry(id);
      r.played += 1;
      if (homeWon) r.wins += 1;
      else r.losses += 1;
    }
    for (const id of awayIds) {
      const r = entry(id);
      r.played += 1;
      if (homeWon) r.losses += 1;
      else r.wins += 1;
    }
    for (const g of games) {
      const home = entry(m.homeTeam!.id);
      const away = entry(m.awayTeam!.id);
      if (g.winner === 'home') {
        home.gamesWon += 1;
        away.gamesLost += 1;
      } else {
        away.gamesWon += 1;
        home.gamesLost += 1;
      }
      home.pointsFor += g.a;
      home.pointsAgainst += g.b;
      away.pointsFor += g.b;
      away.pointsAgainst += g.a;
    }
  }

  if (stats.size === 0) return [];

  const users = await db.user.findMany({
    where: { id: { in: [...stats.keys()] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  const rows: RankingRow[] = [...stats.entries()].map(([userId, s]) => ({
    key: userId,
    name: nameOf.get(userId) ?? '未知选手',
    linkUserIds: [userId],
    wins: s.wins,
    losses: s.losses,
    played: s.played,
    winRate: s.played > 0 ? Math.round((s.wins / s.played) * 100) : 0,
    gamesWon: s.gamesWon,
    gamesLost: s.gamesLost,
    pointsFor: s.pointsFor,
    pointsAgainst: s.pointsAgainst,
  }));
  rows.sort(
    (a, b) =>
      b.wins - a.wins ||
      (b.gamesWon! - b.gamesLost!) - (a.gamesWon! - a.gamesLost!) ||
      (b.pointsFor! - b.pointsAgainst!) - (a.pointsFor! - a.pointsAgainst!) ||
      a.name.localeCompare(b.name, 'zh'),
  );
  return rows.slice(0, limit);
}

// ---------- 分榜共用 ----------

interface MatchData {
  homePlayers: string[];
  awayPlayers: string[];
  winnerSide: 'home' | 'away';
  format: string;
  teamAName: string;
  teamBName: string;
}

interface Entry {
  key: string;
  name: string;
  subName?: string;
  linkUserIds: string[];
  wins: number;
  played: number;
}

async function loadMatchData(): Promise<MatchData[]> {
  const matches = await db.match.findMany({
    where: {
      status: { in: ['FINISHED', 'WALKOVER'] },
      winnerTeamId: { not: null },
      homeTeamId: { not: null },
      awayTeamId: { not: null },
    },
    include: {
      homeTeam: { select: { id: true, name: true, player1Id: true, player2Id: true } },
      awayTeam: { select: { id: true, name: true, player1Id: true, player2Id: true } },
      tournament: { select: { format: true, teamAName: true, teamBName: true } },
    },
  });
  return matches.flatMap((m) => {
    if (!m.homeTeam || !m.awayTeam) return [];
    return [
      {
        homePlayers: [m.homeTeam.player1Id, m.homeTeam.player2Id].filter(
          (x): x is string => Boolean(x),
        ),
        awayPlayers: [m.awayTeam.player1Id, m.awayTeam.player2Id].filter(
          (x): x is string => Boolean(x),
        ),
        winnerSide: m.winnerTeamId === m.homeTeamId ? ('home' as const) : ('away' as const),
        format: m.tournament.format,
        teamAName: m.tournament.teamAName,
        teamBName: m.tournament.teamBName,
      },
    ];
  });
}

function finalize(entries: Map<string, Entry>, limit: number): RankingRow[] {
  const rows: RankingRow[] = [...entries.values()].map((e) => ({
    key: e.key,
    name: e.name,
    subName: e.subName,
    linkUserIds: e.linkUserIds,
    wins: e.wins,
    losses: e.played - e.wins,
    played: e.played,
    winRate: e.played > 0 ? Math.round((e.wins / e.played) * 100) : 0,
  }));
  rows.sort(
    (a, b) =>
      b.wins - a.wins ||
      b.winRate - a.winRate ||
      b.played - a.played ||
      a.name.localeCompare(b.name, 'zh'),
  );
  return rows.slice(0, limit);
}

function bump(
  entries: Map<string, Entry>,
  key: string,
  name: string,
  linkUserIds: string[],
  subName?: string,
): { win: () => void; lose: () => void } {
  let e = entries.get(key);
  if (!e) {
    e = { key, name, subName, linkUserIds, wins: 0, played: 0 };
    entries.set(key, e);
  }
  return {
    win: () => {
      e!.wins += 1;
      e!.played += 1;
    },
    lose: () => {
      e!.played += 1;
    },
  };
}

async function userNameMap(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids)];
  if (uniq.length === 0) return new Map();
  const users = await db.user.findMany({
    where: { id: { in: uniq } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** 单打榜：只统计「1 人 vs 1 人」的比赛（含团体赛中的单打场） */
export async function computeSinglesRanking(limit = 50): Promise<RankingRow[]> {
  const matches = await loadMatchData().then((ms) =>
    ms.filter((m) => m.homePlayers.length === 1 && m.awayPlayers.length === 1),
  );
  const entries = new Map<string, Entry>();
  const names = await userNameMap(matches.flatMap((m) => [...m.homePlayers, ...m.awayPlayers]));

  for (const m of matches) {
    const [hp] = m.homePlayers;
    const [ap] = m.awayPlayers;
    const homeWon = m.winnerSide === 'home';
    const hw = bump(entries, hp, names.get(hp) ?? '未知选手', [hp]);
    const aw = bump(entries, ap, names.get(ap) ?? '未知选手', [ap]);
    if (homeWon) hw.win();
    else aw.win();
    (homeWon ? aw : hw).lose();
  }
  return finalize(entries, limit);
}

/** 双打组合榜：只统计「2 人 vs 2 人」的比赛，以组合（两名选手的无序对）为单位 */
export async function computePairsRanking(limit = 50): Promise<RankingRow[]> {
  const matches = await loadMatchData().then((ms) =>
    ms.filter((m) => m.homePlayers.length === 2 && m.awayPlayers.length === 2),
  );
  const entries = new Map<string, Entry>();
  const names = await userNameMap(matches.flatMap((m) => [...m.homePlayers, ...m.awayPlayers]));

  for (const m of matches) {
    const pairKey = (ids: string[]) => [...ids].sort().join('+');
    const pairName = (ids: string[]) =>
      [...ids].sort().map((id) => names.get(id) ?? '未知选手').join(' / ');

    const homeKey = pairKey(m.homePlayers);
    const awayKey = pairKey(m.awayPlayers);
    const homeWon = m.winnerSide === 'home';
    const hw = bump(entries, homeKey, pairName(m.homePlayers), m.homePlayers);
    const aw = bump(entries, awayKey, pairName(m.awayPlayers), m.awayPlayers);
    if (homeWon) hw.win();
    else aw.win();
    (homeWon ? aw : hw).lose();
  }
  return finalize(entries, limit);
}

/** 团体榜：团体赛（TEAM）中按代表队统计比赛胜场（同队名跨赛事合并） */
export async function computeTeamRanking(limit = 50): Promise<RankingRow[]> {
  const matches = await loadMatchData().then((ms) => ms.filter((m) => m.format === 'TEAM'));
  const entries = new Map<string, Entry>();

  for (const m of matches) {
    const winnerName = m.winnerSide === 'home' ? m.teamAName : m.teamBName;
    const loserName = m.winnerSide === 'home' ? m.teamBName : m.teamAName;
    const w = bump(entries, winnerName, winnerName, []);
    w.win();
    const l = bump(entries, loserName, loserName, []);
    l.lose();
  }
  return finalize(entries, limit);
}
