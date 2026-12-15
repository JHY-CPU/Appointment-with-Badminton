// 个人主页：战绩 + 历史 + 参与记录
import { db } from '@/lib/db';
import { getLeaderboard } from '@/lib/leaderboard';
import { getRules } from '@/lib/scoring/rules';
import { parseScoreLog, replayMatch } from '@/lib/scoring/engine';

export interface MatchHistoryRow {
  id: string;
  tournamentId: string;
  tournamentName: string;
  opponent: string;
  score: string;
  won: boolean | null; // null = 判负（未实际交手）
  finishedAt: string;
}

export interface ProfileStats {
  rank: number | null;
  wins: number;
  losses: number;
  played: number;
  winRate: number;
}

export async function getProfileData(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, studentId: true, createdAt: true },
  });
  if (!user) return null;

  // 积分榜排名
  // 整张榜只算一次并缓存，不再每个个人主页都重算
  const leaderboard = await getLeaderboard(Number.MAX_SAFE_INTEGER);
  const lbRow = leaderboard.find((r) => r.key === userId);
  const rank = lbRow ? leaderboard.indexOf(lbRow) + 1 : null;
  const stats: ProfileStats = {
    rank,
    wins: lbRow?.wins ?? 0,
    losses: lbRow?.losses ?? 0,
    played: lbRow?.played ?? 0,
    winRate: lbRow?.winRate ?? 0,
  };

  // 比赛历史（最近 10 场完赛）
  const matches = await db.match.findMany({
    where: {
      status: { in: ['FINISHED', 'WALKOVER'] },
      OR: [
        { homeTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
        { awayTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
      ],
    },
    include: {
      homeTeam: { select: { id: true, name: true, player1Id: true, player2Id: true } },
      awayTeam: { select: { id: true, name: true, player1Id: true, player2Id: true } },
      tournament: { select: { id: true, name: true, rulesId: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: 10,
  });

  const history: MatchHistoryRow[] = matches.map((m) => {
    const isHome =
      !!m.homeTeam && [m.homeTeam.player1Id, m.homeTeam.player2Id].includes(userId);
    const myTeam = isHome ? m.homeTeam : m.awayTeam;
    const opponent = isHome ? (m.awayTeam?.name ?? '待定') : (m.homeTeam?.name ?? '待定');
    const won = m.winnerTeamId ? m.winnerTeamId === myTeam?.id : null;

    let score = '判负';
    if (m.status === 'WALKOVER') {
      // 弃权/判负按实际胜负方向展示，便于区分「对手弃权我胜」与「我弃权负」
      score = won === null ? '弃权' : won ? '胜（弃权）' : '负（弃权）';
    } else {
      const snap = replayMatch(parseScoreLog(m.scoreLog), getRules(m.tournament.rulesId));
      // 以我的视角展示局分（我方分数在前）
      const flip = !isHome;
      score = snap.games
        .map((g) => (flip ? `${g.b}-${g.a}` : `${g.a}-${g.b}`))
        .join('  ');
    }

    return {
      id: m.id,
      tournamentName: m.tournament.name,
      tournamentId: m.tournament.id,
      opponent,
      score,
      won,
      finishedAt: m.updatedAt.toISOString(),
    };
  });

  return { user, stats, history };
}
