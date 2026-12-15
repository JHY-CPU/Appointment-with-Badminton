'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import type { TournamentBundle } from '@/lib/tournament/dto';
import { getRules } from '@/lib/scoring/rules';
import { knockoutRoundLabel, formatScore, MATCH_STATUS_LABELS } from '@/lib/labels';
import { Button, Card, Empty, Select } from '@/components/ui';

export default function ScoreDesk({ initial }: { initial: TournamentBundle }) {
  const [bundle, setBundle] = useState(initial);
  const [explicitId, setExplicitId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  /** 请求序号：只采纳最后一次发起的请求结果，先发后到的旧数据不能覆盖新比分 */
  const seqRef = useRef(0);
  const t = bundle.tournament;
  const rules = getRules(t.rulesId);

  const refresh = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const data = await api<TournamentBundle>(`/api/tournaments/${t.id}`);
      if (seq === seqRef.current) setBundle(data);
    } catch {
      // 轮询失败静默重试
    }
  }, [t.id]);

  // 页面在后台标签页时不轮询，回到前台立即同步
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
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

  /** 判负会立即结束比赛并把胜者送进下一轮，先让组织者确认，避免手滑 */
  function walkover(side: 'home' | 'away') {
    if (!selected) return;
    const winner = side === 'home' ? selected.homeName : selected.awayName;
    const loser = side === 'home' ? selected.awayName : selected.homeName;
    if (confirm(`确定判 ${winner} 胜吗？\n${loser} 按弃权处理，本场立即结束；如需恢复可使用「撤销结果」。`)) {
      void op('walkover', { side });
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
    <div><div className="page-heading"><div><h1>赛事记分台</h1><p>{t.name} · 选择场次后，点击对应选手的加分按钮。</p></div></div><div className="grid gap-6 xl:grid-cols-[290px_minmax(0,1fr)]">
      {/* 场次列表 */}
      <div className="hidden space-y-2 xl:block">
        <h2 className="mb-2 font-semibold text-content">待赛 / 进行中（{ordered.length}）</h2>
        {ordered.length === 0 && <Empty>暂无可记分的场次</Empty>}
        {ordered.map((m) => (
          <button
            key={m.id}
            onClick={() => setExplicitId(m.id)}
            aria-pressed={selected?.id === m.id}
            className={`w-full border px-3 py-2.5 text-left text-sm transition-colors ${
              selected?.id === m.id
                ? 'border-volt bg-volt/10'
                : 'border-edge bg-panel hover:border-volt/50'
            }`}
          >
            <div className="flex items-center justify-between font-numeric text-xs text-muted">
              <span>
                {m.courtNo ? `${m.courtNo} 号场` : '待定'}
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
              <span className="truncate font-bold text-content">{m.homeName}</span>
              <span className={`shrink-0 font-numeric text-xs font-bold ${m.status === 'IN_PROGRESS' ? 'text-volt' : 'text-subtle'}`}>
                {formatScore(m) || 'vs'}
              </span>
              <span className="truncate font-bold text-content">{m.awayName}</span>
            </div>
          </button>
        ))}
      </div>

      {/* 记分面板 */}
      <div>
        <div className="mb-4 xl:hidden">
          <label htmlFor="score-match" className="field-label">当前场次 · {ordered.length} 场待赛或进行中</label>
          <Select id="score-match" value={selected?.id ?? ''} onChange={(e) => setExplicitId(e.target.value)} disabled={!selected}>
            {!selected && <option value="">暂无可记分的场次</option>}
            {selected && !ordered.some((m) => m.id === selected.id) && (
              <option value={selected.id}>{selected.homeName} vs {selected.awayName} · 已结束</option>
            )}
            {ordered.map((m) => (
              <option key={m.id} value={m.id}>
                {m.courtNo ? `${m.courtNo}号场 · ` : ''}{m.homeName} vs {m.awayName} · {MATCH_STATUS_LABELS[m.status]}
              </option>
            ))}
          </Select>
        </div>
        {!selected ? (
          <Empty>请选择一场比赛开始记分</Empty>
        ) : (
          <Card className="p-7">
            <div className="flex items-center justify-between font-numeric text-xs font-bold text-muted">
              <span>
                {roundLabel(selected.round)}
                {selected.groupName ? ` · ${selected.groupName} 组` : ''}
                {selected.courtNo ? ` · ${selected.courtNo} 号场` : ''}
              </span>
              <span className="text-volt">
                {rules.pointsPerGame} 分制 · 封顶 {rules.hardCap}
              </span>
            </div>

            <div className="score-display mt-6 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
              <div
                className={`break-words text-right text-base font-semibold sm:text-xl ${
                  selected.winnerTeamId === selected.homeTeamId ? 'text-volt' : 'text-content'
                }`}
              >
                {selected.homeName}
              </div>
              <div className="text-center">
                {selected.status === 'FINISHED' || selected.status === 'WALKOVER' ? (
                  <div className="font-numeric text-4xl font-semibold text-muted">
                    {selected.score.gamesWon.home}
                    <span className="mx-2 text-muted">:</span>
                    {selected.score.gamesWon.away}
                  </div>
                ) : (
                  <div className="score-glow font-numeric text-5xl font-semibold sm:text-7xl tabular-nums text-content">
                    {selected.score.current.a}
                    <span className="mx-2 text-muted">:</span>
                    {selected.score.current.b}
                  </div>
                )}
              </div>
              <div
                className={`break-words text-left text-base font-semibold sm:text-xl ${
                  selected.winnerTeamId === selected.awayTeamId ? 'text-volt' : 'text-content'
                }`}
              >
                {selected.awayName}
              </div>
            </div>

            {/* 已完成局 */}
            {selected.score.games.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {selected.score.games.map((g, i) => (
                  <span key={i} className="bg-surface-muted px-2.5 py-1 font-numeric text-xs font-bold text-subtle">
                    G{i + 1} {g.a}-{g.b}
                  </span>
                ))}
                {selected.status !== 'FINISHED' && (
                  <span className="font-numeric text-xs text-muted">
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
                <span className="text-lg font-semibold text-volt">
                  比赛结束 ·{' '}
                  {selected.winnerTeamId === selected.homeTeamId ? selected.homeName : selected.awayName} 获胜
                </span>
                <p className="mt-1 font-numeric text-xs text-subtle">胜者已自动进入下一轮（如适用）</p>
                {/* 记错比分 / 误判负后的退路：下一场已开打时服务端会拒绝 */}
                {t.status === 'IN_PROGRESS' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('确定撤销本场结果并重置吗？本场比分会被清空，下一场对应位置的晋级也会撤回。')) {
                        void op('reset');
                      }
                    }}
                  >
                    撤销结果，重新进行这一场
                  </Button>
                )}
              </div>
            )}

            {t.status !== 'IN_PROGRESS' && (
              <p className="mt-6 text-center text-sm text-muted">
                赛事状态为「{t.status}」，请在组织者后台点击「开赛」后再记分
              </p>
            )}

            {msg && <p className="mt-4 text-center text-sm font-bold text-heat">{msg}</p>}

            {canScore && (
              <>
                <div className="mt-7 grid grid-cols-2 gap-4">
                  <Button
                    size="lg"
                    className="!py-6 !text-base break-words sm:!text-lg"
                    onClick={() => op('point', { side: 'home' })}
                    disabled={busy}
                  >
                    {selected.homeName} +1
                  </Button>
                  <Button
                    size="lg"
                    variant="flash"
                    className="!py-6 !text-base break-words sm:!text-lg"
                    onClick={() => op('point', { side: 'away' })}
                    disabled={busy}
                  >
                    {selected.awayName} +1
                  </Button>
                </div>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => op('undo')} disabled={busy}>
                    撤销上一分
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
                  <Button variant="ghost" size="sm" onClick={() => walkover('home')} disabled={busy}>
                    判 {selected.homeName} 胜
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => walkover('away')} disabled={busy}>
                    判 {selected.awayName} 胜
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}
        <p className="mt-4 text-center font-numeric text-xs text-muted">
          比分每 5 秒自动同步 · 观众可扫码查看实时比分，无需登录
        </p>
      </div>
    </div></div>
  );
}
