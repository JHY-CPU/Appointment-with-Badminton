// 赛果海报数据：冠军/亚军/季军提取
import type { TournamentBundle } from '@/lib/tournament/dto';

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

export function getPosterData(bundle: TournamentBundle, typeLabel: string): PosterData {
  const { tournament, matches, standings } = bundle;
  const ko = matches.filter((m) => m.stage === 'KNOCKOUT');
  const finished = matches.filter((m) => m.status === 'FINISHED' || m.status === 'WALKOVER');

  let champion: string | null = null;
  let runnerUp: string | null = null;
  let third: string[] = [];
  let finalScore: string | null = null;

  if (tournament.format === 'TEAM') {
    // 团体赛：总比分定冠军
    const teamMatches = matches.filter((m) => m.stage === 'TEAM');
    const winsA = teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.homeTeamId).length;
    const winsB = teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.awayTeamId).length;
    if (winsA !== winsB) {
      champion = winsA > winsB ? tournament.teamAName : tournament.teamBName;
      runnerUp = winsA > winsB ? tournament.teamBName : tournament.teamAName;
    }
    finalScore = `${winsA} : ${winsB}`;
  } else if (ko.length > 0) {
    const finalMatch = ko.reduce((a, b) => (b.round > a.round ? b : a));
    if (finalMatch.winnerTeamId) {
      champion = finalMatch.winnerTeamId === finalMatch.homeTeamId ? finalMatch.homeName : finalMatch.awayName;
      runnerUp = finalMatch.winnerTeamId === finalMatch.homeTeamId ? finalMatch.awayName : finalMatch.homeName;
      if (finalMatch.status === 'FINISHED') {
        finalScore = finalMatch.score.games.map((g) => `${g.a}-${g.b}`).join('  ');
      }
    }
    // 并列季军：半决赛败者
    if (finalMatch.round > 1) {
      const semis = ko.filter((m) => m.round === finalMatch.round - 1);
      third = semis
        .filter((m) => m.status === 'FINISHED' && m.winnerTeamId)
        .map((m) => (m.winnerTeamId === m.homeTeamId ? m.awayName : m.homeName))
        .filter((n) => n !== '待定');
    }
  } else if (standings.length > 0) {
    const rows = standings.flatMap((g) => g.rows).sort((a, b) => a.rank - b.rank);
    champion = rows[0]?.teamName ?? null;
    runnerUp = rows[1]?.teamName ?? null;
    third = [rows[2]?.teamName].filter((n): n is string => Boolean(n));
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
    matchCount: finished.length,
  };
}
