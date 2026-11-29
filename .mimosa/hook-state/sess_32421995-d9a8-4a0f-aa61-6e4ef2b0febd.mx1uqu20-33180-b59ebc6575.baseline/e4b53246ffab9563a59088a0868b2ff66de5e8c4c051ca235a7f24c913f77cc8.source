import type { MatchDTO } from '@/lib/tournament/dto';
import { MATCH_STATUS_LABELS, formatScore } from '@/lib/labels';

/** 单场比赛行：场地 / 分组 / 对阵 / 比分 / 状态 */
export function MatchRow({ match }: { match: MatchDTO }) {
  const homeWin = match.winnerTeamId && match.winnerTeamId === match.homeTeamId;
  const awayWin = match.winnerTeamId && match.winnerTeamId === match.awayTeamId;
  const score = formatScore(match);
  const live = match.status === 'IN_PROGRESS';
  const sub = match.groupName
    ? `${match.groupName} 组`
    : match.stage === 'KNOCKOUT'
      ? '淘汰赛'
      : match.stage === 'TEAM'
        ? '团体赛'
        : '';

  return (
    <div
      className={`flex items-center gap-3 border bg-panel px-3 py-2.5 text-sm transition-colors ${
        live ? 'border-heat/40' : 'border-edge hover:border-volt/40'
      }`}
    >
      <div className="w-16 shrink-0 font-mono text-[10px] uppercase leading-4 tracking-widest text-slate-500">
        <div>{match.courtNo ? `${match.courtNo} 号场` : '待定'}</div>
        {sub && <div>{sub}</div>}
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span
          className={`truncate font-bold ${homeWin ? 'text-volt' : live ? 'text-white' : 'text-slate-200'}`}
        >
          {match.homeName}
        </span>
        <span
          className={`shrink-0 font-mono text-xs font-bold ${live ? 'score-glow text-volt' : 'text-slate-400'}`}
        >
          {score || 'vs'}
        </span>
        <span
          className={`truncate font-bold ${awayWin ? 'text-volt' : live ? 'text-white' : 'text-slate-200'}`}
        >
          {match.awayName}
        </span>
      </div>
      <span
        className={`shrink-0 font-mono text-[10px] font-bold uppercase tracking-widest ${
          live ? 'text-heat' : match.status === 'READY' ? 'text-flash' : 'text-slate-500'
        }`}
      >
        {live && <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />}
        {MATCH_STATUS_LABELS[match.status] ?? match.status}
      </span>
    </div>
  );
}
