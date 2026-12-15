// 赛果海报数据：冠军/亚军/季军提取
import type { MatchDTO, TournamentBundle } from '@/lib/tournament/dto';

export interface PosterData {
  tournamentName: string;
  typeLabel: string;
  champion: string | null;
  runnerUp: string | null;
  third: string[];
  finalScore: string | null;
  venue: string;
  dateLabel: string;
  matchCount: number;
}

const isDecided = (m: MatchDTO) => m.status === 'FINISHED' || m.status === 'WALKOVER';

/**
 * 提取赛果。冠军只在真正产生时才返回，否则 champion / runnerUp 为 null：
 * - 团体赛：一队先拿满多数场次（五场三胜即 3 胜），或全部打完后总比分领先；
 * - 淘汰赛 / 小组赛+淘汰赛：只看淘汰赛决赛（小组赛打完但淘汰赛还没生成时没有冠军）；
 * - 单循环：全部比赛结束后按最终排名。
 */
export function getPosterData(bundle: TournamentBundle, typeLabel: string): PosterData {
  const { tournament, matches, standings } = bundle;
  const ko = matches.filter((m) => m.stage === 'KNOCKOUT');

  let champion: string | null = null;
  let runnerUp: string | null = null;
  let third: string[] = [];
  let finalScore: string | null = null;

  if (tournament.format === 'TEAM') {
    const teamMatches = matches.filter((m) => m.stage === 'TEAM');
    const winsA = teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.homeTeamId).length;
    const winsB = teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.awayTeamId).length;
    const allPlayed = teamMatches.length > 0 && teamMatches.every(isDecided);
    const majority = Math.floor(teamMatches.length / 2) + 1;
    const decided =
      teamMatches.length > 0 && (winsA >= majority || winsB >= majority || (allPlayed && winsA !== winsB));
    finalScore = `${winsA} : ${winsB}`;
    if (decided) {
      champion = winsA > winsB ? tournament.teamAName : tournament.teamBName;
      runnerUp = winsA > winsB ? tournament.teamBName : tournament.teamAName;
    }
  } else if (tournament.format === 'KNOCKOUT' || tournament.format === 'GROUP_KNOCKOUT') {
    if (ko.length > 0) {
      const finalMatch = ko.reduce((a, b) => (b.round > a.round ? b : a));
      // 并列季军：半决赛落败方（弃权判负的半决赛同样算数）
      third = ko
        .filter((m) => m.round === finalMatch.round - 1)
        .filter((m) => isDecided(m) && m.winnerTeamId)
        .map((m) => (m.winnerTeamId === m.homeTeamId ? m.awayName : m.homeName))
        .filter((n) => n !== '待定');
      if (isDecided(finalMatch) && finalMatch.winnerTeamId) {
        champion = finalMatch.winnerTeamId === finalMatch.homeTeamId ? finalMatch.homeName : finalMatch.awayName;
        runnerUp = finalMatch.winnerTeamId === finalMatch.homeTeamId ? finalMatch.awayName : finalMatch.homeName;
        if (finalMatch.status === 'FINISHED') {
          finalScore = finalMatch.score.games.map((g) => `${g.a}-${g.b}`).join('  ');
        }
      }
    }
  } else if (standings.length > 0) {
    // 单循环：全部比赛结束才有最终排名
    const groupMatches = matches.filter((m) => m.stage === 'GROUP');
    if (groupMatches.length > 0 && groupMatches.every(isDecided)) {
      const rows = standings.flatMap((g) => g.rows).sort((a, b) => a.rank - b.rank);
      champion = rows[0]?.teamName ?? null;
      runnerUp = rows[1]?.teamName ?? null;
      third = [rows[2]?.teamName].filter((n): n is string => Boolean(n));
    }
  }

  return {
    tournamentName: tournament.name,
    typeLabel,
    champion,
    runnerUp,
    third,
    finalScore,
    venue: tournament.venue || '校园球场',
    dateLabel: tournament.startDate
      ? new Date(tournament.startDate).toLocaleDateString('zh-CN')
      : new Date().toLocaleDateString('zh-CN'),
    matchCount: matches.filter(isDecided).length,
  };
}
