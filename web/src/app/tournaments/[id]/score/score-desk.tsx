'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { TournamentBundle } from '@/lib/tournament/dto';
import { getRules } from '@/lib/scoring/rules';
import { knockoutRoundLabel, formatScore, MATCH_STATUS_LABELS } from '@/lib/labels';
import { Button, Card, Empty } from '@/components/ui';

export default function ScoreDesk({ initial }: { initial: TournamentBundle }) {
  const [bundle, setBundle] = useState(initial);
  const [explicitId, setExplicitId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const t = bundle.tournament;
  const rules = getRules(t.rulesId);

  const refresh = useCallback(async () => {
    try {
      const data = await api<TournamentBundle>(`/api/tournaments/${t.id}`);
      setBundle(data);
    } catch {
      // 轮询失败静默重试
    }
  }, [t.id]);

  useEffect(() => {
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  const playable = bundle.matches.filter(
    (m) => ['IN_PROGRESS', 'READY'].includes(m.status) && m.homeTeamId && m.awayTeamId,
  );
  const ordered = [
    ...playable.filter((m) => m.status === 'IN_PROGRESS'),
    ...playable.filter((m) => m.status === 'READY'),
  ];
  // 选中场次：优先用户点选的（含刚完赛的，用于展示结果横幅），否则自动跟随第一场
  const selected =
    bundle.matches.find(
      (m) => m.id === explicitId && ['READY', 'IN_PROGRESS', 'FINISHED', 'WALKOVER'].includes(m.status),
    ) ??
    ordered[0] ??
    null;

  async function op(opName: string, extra?: object) {
    if (!selected) return;
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/matches/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ op: opName, ...extra }),
      });
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  function roundLabel(round: number): string {
    const ko = bundle.matches.filter((m) => m.stage === 'KNOCKOUT');
    if (selected?.stage === 'KNOCKOUT' && ko.length > 0) {
      return knockoutRoundLabel(
        round,
        Math.min(...ko.map((m) => m.round)),
        Math.max(...ko.map((m) => m.round)),
      );
    }
    return `第 ${round} 轮`;
  }

  const canScore = t.status === 'IN_PROGRESS' && selected && ['READY', 'IN_PROGRESS'].includes(selected.status);

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      {/* 场次列表 */}
      <div className="space-y-2">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Match Queue</p>
        <h2 className="mb-2 font-black text-white">待赛 / 进行中（{ordered.length}）</h2>
        {ordered.length === 0 && <Empty>暂无可记分的场次</Empty>}
        {ordered.map((m) => (
          <button
            key={m.id}
            onClick={() => setExplicitId(m.id)}
            className={`w-full border px-3 py-2.5 text-left text-sm transition-all ${
              selected?.id === m.id
                ? 'border-volt bg-volt/10'
                : 'border-edge bg-panel hover:border-volt/50'
            }`}
          >
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-slate-500">
              <span>
                {m.courtNo ? `COURT ${m.courtNo}` : '待定'}
                {m.groupName ? ` · ${m.groupName}组` : ''}
              </span>
              <span className={m.status === 'IN_PROGRESS' ? 'font-bold text-heat' : 'text-flash'}>
                {m.status === 'IN_PROGRESS' && (
                  <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
                )}
                {MATCH_STATUS_LABELS[m.status]}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="truncate font-bold text-white">{m.homeName}</span>
              <span className={`shrink-0 font-mono text-xs font-bold ${m.status === 'IN_PROGRESS' ? 'text-volt' : 'text-slate-400'}`}>
                {formatScore(m) || 'vs'}
              </span>
              <span className="truncate font-bold text-white">{m.awayName}</span>
            </div>
          </button>
        ))}
      </div>

      {/* 记分面板 */}
      <div>
        {!selected ? (
          <Empty>请选择左侧场次开始记分</Empty>
        ) : (
          <Card className="p-7">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">
              <span>
                {roundLabel(selected.round)}
                {selected.groupName ? ` · ${selected.groupName} 组` : ''}
                {selected.courtNo ? ` · COURT ${selected.courtNo}` : ''}
              </span>
              <span className="text-volt">
                {rules.pointsPerGame} PTS · CAP {rules.hardCap}
              </span>
            </div>

            <div className="mt-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <div
                className={`text-right text-2xl font-black ${
                  selected.winnerTeamId === selected.homeTeamId ? 'text-volt' : 'text-white'
                }`}
              >
                {selected.homeName}
              </div>
              <div className="text-center">
                {selected.status === 'FINISHED' || selected.status === 'WALKOVER' ? (
                  <div className="font-mono text-4xl font-black text-slate-500">
                    {selected.score.gamesWon.home}
                    <span className="mx-2 text-slate-700">:</span>
                    {selected.score.gamesWon.away}
                  </div>
                ) : (
                  <div className="score-glow font-mono text-7xl font-black tabular-nums text-white">
                    {selected.score.current.a}
                    <span className="mx-2 text-slate-600">:</span>
                    {selected.score.current.b}
                  </div>
                )}
              </div>
              <div
                className={`text-left text-2xl font-black ${
                  selected.winnerTeamId === selected.awayTeamId ? 'text-volt' : 'text-white'
                }`}
              >
                {selected.awayName}
              </div>
            </div>

            {/* 已完成局 */}
            {selected.score.games.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {selected.score.games.map((g, i) => (
                  <span key={i} className="bg-white/10 px-2.5 py-1 font-mono text-xs font-bold text-slate-300">
                    G{i + 1} {g.a}-{g.b}
                  </span>
                ))}
                {selected.status !== 'FINISHED' && (
                  <span className="font-mono text-xs text-slate-500">
                    局分 {selected.score.gamesWon.home}-{selected.score.gamesWon.away}
                  </span>
                )}
              </div>
            )}

            {selected.score.intervalDue && selected.status === 'IN_PROGRESS' && (
              <div className="mt-4 border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-center text-sm font-bold text-amber-300">
                ⏸ 已到技术间歇点（一方先到 {rules.intervalAt} 分），请安排 60 秒休息
              </div>
            )}

            {['FINISHED', 'WALKOVER'].includes(selected.status) && (
              <div className="mt-5 border border-volt/30 bg-volt/10 px-4 py-4 text-center">
                <span className="text-lg font-black text-volt">
                  🏆 比赛结束 ·{' '}
                  {selected.winnerTeamId === selected.homeTeamId ? selected.homeName : selected.awayName} 获胜
                </span>
                <p className="mt-1 font-mono text-xs text-slate-400">胜者已自动进入下一轮（如适用）</p>
              </div>
            )}

            {t.status !== 'IN_PROGRESS' && (
              <p className="mt-6 text-center text-sm text-slate-500">
                赛事状态为「{t.status}」，请在组织者后台点击「开赛」后再记分
              </p>
            )}

            {msg && <p className="mt-4 text-center text-sm font-bold text-heat">{msg}</p>}

            {canScore && (
              <>
                <div className="mt-7 grid grid-cols-2 gap-4">
                  <Button
                    size="lg"
                    className="!py-6 text-xl"
                    onClick={() => op('point', { side: 'home' })}
                    disabled={busy}
                  >
                    ◀ {selected.homeName} +1
                  </Button>
                  <Button
                    size="lg"
                    variant="flash"
                    className="!py-6 text-xl"
                    onClick={() => op('point', { side: 'away' })}
                    disabled={busy}
                  >
                    {selected.awayName} +1 ▶
                  </Button>
                </div>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => op('undo')} disabled={busy}>
                    ↩ 悔 1 分
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (confirm('确定清空比分重新开始这一场吗？')) void op('reset');
                    }}
                    disabled={busy}
                  >
                    重置
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => op('walkover', { side: 'home' })} disabled={busy}>
                    判 {selected.homeName} 胜
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => op('walkover', { side: 'away' })} disabled={busy}>
                    判 {selected.awayName} 胜
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}
        <p className="mt-4 text-center font-mono text-xs text-slate-600">
          数据每 5s 自动同步 · 比分墙（/live）供观众扫码观看，无需登录
        </p>
      </div>
    </div>
  );
}
