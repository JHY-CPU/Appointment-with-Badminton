'use client';

import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '@/lib/client';
import type { GroupStandingsDTO, MatchDTO } from '@/lib/tournament/dto';
import {
  TYPE_LABELS,
  FORMAT_LABELS,
  rulesLabel,
  knockoutRoundLabel,
  formatScore,
} from '@/lib/labels';
import { Card, Empty, SectionHeader } from '@/components/ui';
import { StandingsTable } from '@/components/standings-table';
import { MatchRow } from '@/components/match-row';

interface LiveResp {
  tournament: {
    id: string;
    name: string;
    type: string;
    format: string;
    status: string;
    venue: string;
    courtCount: number;
    rulesId: string;
    teamAName: string;
    teamBName: string;
  };
  inProgress: MatchDTO[];
  upcoming: MatchDTO[];
  recentFinished: MatchDTO[];
  standings: GroupStandingsDTO[];
  knockout: MatchDTO[];
  teamMatches: MatchDTO[];
}

function LiveMatchCard({ m }: { m: MatchDTO }) {
  return (
    <div className="clip-corner relative border-2 border-heat/50 bg-panel p-5 shadow-[0_0_36px_rgba(255,77,94,0.12)]">
      <span className="absolute left-0 top-0 h-0.5 w-16 bg-heat" />
      <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-[0.25em]">
        <span className="text-slate-500">
          {m.courtNo ? `COURT ${m.courtNo}` : '待定'}
          {m.groupName ? ` · ${m.groupName}组` : m.stage === 'KNOCKOUT' ? ' · KO' : ''}
        </span>
        <span className="flex items-center gap-1.5 text-heat">
          <span className="live-dot inline-block h-2 w-2 rounded-full bg-heat" />
          LIVE
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="truncate text-right text-xl font-black text-white">{m.homeName}</div>
        <div className="text-center">
          <div className="font-mono text-5xl font-black tabular-nums text-white">
            {m.score.current.a}
            <span className="mx-1.5 text-slate-600">:</span>
            {m.score.current.b}
          </div>
          {m.score.games.length > 0 && (
            <div className="mt-1 font-mono text-xs text-slate-500">{formatScore(m)}</div>
          )}
        </div>
        <div className="truncate text-left text-xl font-black text-white">{m.awayName}</div>
      </div>
      <div className="mt-3 text-center font-mono text-xs text-slate-500">
        局分 <span className="font-bold text-volt">{m.score.gamesWon.home}</span>
        {' - '}
        <span className="font-bold text-volt">{m.score.gamesWon.away}</span>
      </div>
      {m.score.intervalDue && (
        <div className="mt-3 border border-amber-400/30 bg-amber-400/10 px-2 py-1.5 text-center text-xs font-bold text-amber-300">
          ⏸ 技术间歇
        </div>
      )}
    </div>
  );
}

export default function LiveBoard({ tournamentId }: { tournamentId: string }) {
  const [data, setData] = useState<LiveResp | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api<LiveResp>(`/api/tournaments/${tournamentId}/live`);
      setData(d);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    }
  }, [tournamentId]);

  useEffect(() => {
    const first = setTimeout(load, 0); // 立即拉取一次
    const timer = setInterval(load, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  if (!data) {
    return <Empty>{error ? `加载失败：${error}` : '加载中…'}</Empty>;
  }
  // 客户端轮询模式：data 非空即已在浏览器中，可安全读取地址用于二维码
  const url = window.location.href;
  const t = data.tournament;
  const koMin = data.knockout.length ? Math.min(...data.knockout.map((m) => m.round)) : 1;
  const koMax = data.knockout.length ? Math.max(...data.knockout.map((m) => m.round)) : 1;
  const koRounds = [...new Set(data.knockout.map((m) => m.round))].sort((a, b) => b - a);

  return (
    <div className="space-y-8">
      {/* 头部 + 二维码 */}
      <div className="clip-corner relative overflow-hidden border border-edge bg-panel">
        <div className="court-lines absolute inset-0 opacity-50" />
        <div className="relative flex flex-wrap items-start justify-between gap-4 p-6">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-heat">
              <span className="live-dot inline-block h-2 w-2 rounded-full bg-heat" />
              Live Center
            </p>
            <h1 className="mt-2 text-2xl font-black text-white">{t.name}</h1>
            <p className="mt-2 font-mono text-xs text-slate-400">
              {TYPE_LABELS[t.type]} · {FORMAT_LABELS[t.format]} · {rulesLabel(t.rulesId)} ·{' '}
              {t.venue || '场地待定'}（{t.courtCount} 片）
            </p>
          </div>
          <div className="flex items-center gap-3 border border-edge bg-black/30 p-3">
            {url && <QRCodeSVG value={url} size={84} fgColor="#e9eef4" bgColor="transparent" />}
            <div className="max-w-[150px] text-[11px] leading-5 text-slate-500">
              扫码看实时比分
              <br />
              每 5 秒自动刷新
            </div>
          </div>
        </div>
      </div>

      {/* 团体赛总比分横幅 */}
      {t.format === 'TEAM' && data.teamMatches.length > 0 && (
        <div className="clip-corner flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border border-volt/40 bg-volt/[0.06] px-6 py-5">
          <span className="text-2xl font-black text-white">{t.teamAName}</span>
          <span className="score-glow font-mono text-6xl font-black tabular-nums text-volt">
            {data.teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.homeTeamId).length}
            <span className="mx-2 text-slate-600">:</span>
            {data.teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.awayTeamId).length}
          </span>
          <span className="text-2xl font-black text-white">{t.teamBName}</span>
          <span className="font-mono text-xs text-slate-500">五场三胜</span>
        </div>
      )}

      {/* 进行中 */}
      <section>
        <SectionHeader en="Now Playing" zh={`进行中（${data.inProgress.length}）`} />
        {data.inProgress.length === 0 ? (
          <Empty>当前没有进行中的比赛</Empty>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.inProgress.map((m) => (
              <LiveMatchCard key={m.id} m={m} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* 即将上场 */}
        <section>
          <SectionHeader en="On Deck" zh="即将上场" />
          {data.upcoming.length === 0 ? (
            <Empty>暂无待赛场次</Empty>
          ) : (
            <div className="space-y-1.5">
              {data.upcoming.map((m) => (
                <MatchRow key={m.id} match={m} />
              ))}
            </div>
          )}
        </section>

        {/* 最近结束 */}
        <section>
          <SectionHeader en="Results" zh="最近结束" />
          {data.recentFinished.length === 0 ? (
            <Empty>暂无完赛场次</Empty>
          ) : (
            <div className="space-y-1.5">
              {data.recentFinished.map((m) => (
                <MatchRow key={m.id} match={m} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 团体赛五场 */}
      {data.teamMatches.length > 0 && (
        <section>
          <SectionHeader en="Team Matches" zh="团体赛五场" />
          <div className="space-y-1.5">
            {data.teamMatches.map((m) => (
              <MatchRow key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      {/* 排名 */}
      {data.standings.length > 0 && (
        <section>
          <SectionHeader en="Standings" zh="小组排名" />
          <Card>
            <StandingsTable standings={data.standings} />
          </Card>
        </section>
      )}

      {/* 淘汰赛 */}
      {data.knockout.length > 0 && (
        <section>
          <SectionHeader en="Knockout" zh="淘汰赛" />
          <div className="space-y-4">
            {koRounds.map((round) => (
              <div key={round}>
                <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">
                  {knockoutRoundLabel(round, koMin, koMax)}
                </div>
                <div className="space-y-1.5">
                  {data.knockout
                    .filter((m) => m.round === round)
                    .map((m) => (
                      <MatchRow key={m.id} match={m} />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
