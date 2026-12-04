// H2H 交手记录：与「每个对手选手」的胜负累计，纯聚合 + 一次查询（不建表、不改 schema）。
// 口径：只统计 FINISHED / WALKOVER；双打时对手两人各记一场（用户视角 W-L）；
//       弃权场同样以 winnerTeamId 判定胜负；无胜方的异常比赛跳过。
import { db } from '@/lib/db';

export interface H2HPlayerRef {
  id: string;
  name: string;
}

export interface H2HTeamRef {
  id: string;
  name: string;
  player1: H2HPlayerRef | null;
  player2: H2HPlayerRef | null;
}

/** 纯函数聚合用的单场比赛视图（日期为完赛时间） */
export interface H2HMatchInput {
  homeTeam: H2HTeamRef | null;
  awayTeam: H2HTeamRef | null;
  winnerTeamId: string | null;
  playedAt: Date | string;
}

/** 用户 vs 某位对手的累计交手记录（wins/losses 均为用户视角） */
export interface H2HRow {
  opponentId: string;
  name: string; // 对手选手姓名（取最近一次交手时）
  wins: number;
  losses: number;
  played: number; // 总交手场次 = wins + losses
  lastPlayed: string; // 最近交手时间（ISO 字符串，便于排序与展示）
  lastOpponentName: string; // 最近一次交手时的对手选手姓名（改名后以最近一次为准）
  lastTeamName: string; // 最近一次交手时对手所在队伍名（双打便于识别）
}

interface TeamPlayers {
  side: 'home' | 'away';
  team: H2HTeamRef;
}

/** 找到用户所在的一侧队伍（双打两人都算本队） */
function sideOfUser(match: H2HMatchInput, userId: string): TeamPlayers | null {
  const inTeam = (team: H2HTeamRef | null) =>
    !!team && [team.player1?.id, team.player2?.id].includes(userId);
  if (inTeam(match.homeTeam)) return { side: 'home', team: match.homeTeam! };
  if (inTeam(match.awayTeam)) return { side: 'away', team: match.awayTeam! };
  return null;
}

/**
 * 纯函数：把比赛列表聚合成「对手 → 战绩」。
 * 输入可乱序，内部按日期比较取最近一次交手的姓名/队伍名。
 * 对阵双方名单中去重，避免脏数据把同一对手算两场。
 */
export function aggregateH2H(matches: readonly H2HMatchInput[], userId: string): H2HRow[] {
  interface Acc {
    row: H2HRow;
    lastTs: number;
  }
  const acc = new Map<string, Acc>();

  for (const match of matches) {
    const mine = sideOfUser(match, userId);
    if (!mine) continue; // 不含该用户的比赛不参与统计
    if (!match.winnerTeamId) continue; // 无胜方无法判定胜负，跳过
    const oppTeam = mine.side === 'home' ? match.awayTeam : match.homeTeam;
    if (!oppTeam) continue;

    const myWon = match.winnerTeamId === mine.team.id;
    const oppWon = match.winnerTeamId === oppTeam.id;
    if (!myWon && !oppWon) continue; // 胜方不属于任何一侧（异常数据），跳过

    const ts =
      match.playedAt instanceof Date
        ? match.playedAt.getTime()
        : new Date(match.playedAt).getTime();
    if (Number.isNaN(ts)) continue;

    const opponents = [oppTeam.player1, oppTeam.player2].filter(
      (p): p is H2HPlayerRef => !!p && p.id !== userId,
    );
    const seen = new Set<string>();
    for (const opp of opponents) {
      if (seen.has(opp.id)) continue;
      seen.add(opp.id);
      let entry = acc.get(opp.id);
      if (!entry) {
        entry = {
          row: {
            opponentId: opp.id,
            name: opp.name,
            wins: 0,
            losses: 0,
            played: 0,
            lastPlayed: new Date(ts).toISOString(),
            lastOpponentName: opp.name,
            lastTeamName: oppTeam.name,
          },
          lastTs: ts,
        };
        acc.set(opp.id, entry);
      }
      // 用户视角：赢则给 wins 记一场，输则 losses 记一场（对手视角正好相反）
      if (myWon) entry.row.wins += 1;
      else entry.row.losses += 1;
      entry.row.played = entry.row.wins + entry.row.losses;
      // 同一对手多次交手时，姓名/队伍名以最近一次为准
      if (ts >= entry.lastTs) {
        entry.lastTs = ts;
        entry.row.name = opp.name;
        entry.row.lastOpponentName = opp.name;
        entry.row.lastTeamName = oppTeam.name;
        entry.row.lastPlayed = new Date(ts).toISOString();
      }
    }
  }

  const rows = [...acc.values()].map((e) => e.row);
  rows.sort(
    (a, b) =>
      b.played - a.played ||
      b.lastPlayed.localeCompare(a.lastPlayed) || // ISO 字符串可直接按时间比较
      a.name.localeCompare(b.name, 'zh'),
  );
  return rows;
}

/**
 * 查询该用户参与的全部 FINISHED / WALKOVER 比赛并聚合交手记录。
 * 一次 findMany 同时 include 双方队伍与球员姓名，避免 N+1。
 */
export async function computeH2H(userId: string, limit = 20): Promise<H2HRow[]> {
  const matches = await db.match.findMany({
    where: {
      status: { in: ['FINISHED', 'WALKOVER'] },
      OR: [
        { homeTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
        { awayTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
      ],
    },
    select: {
      winnerTeamId: true,
      updatedAt: true,
      homeTeam: {
        select: {
          id: true,
          name: true,
          player1: { select: { id: true, name: true } },
          player2: { select: { id: true, name: true } },
        },
      },
      awayTeam: {
        select: {
          id: true,
          name: true,
          player1: { select: { id: true, name: true } },
          player2: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { updatedAt: 'asc' },
  });

  return aggregateH2H(
    matches.map((m) => ({
      winnerTeamId: m.winnerTeamId,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      playedAt: m.updatedAt,
    })),
    userId,
  ).slice(0, limit);
}
