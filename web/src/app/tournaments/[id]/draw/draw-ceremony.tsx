'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, Card } from '@/components/ui';

interface DrawTeam {
  seed: number;
  name: string;
}

interface DrawGroup {
  name: string;
  teams: DrawTeam[];
}

/**
 * 抽签仪式：洗牌 → 按种子序逐个揭晓 → 全部落位
 */
export default function DrawCeremony({
  groups,
  tournamentId,
}: {
  groups: DrawGroup[];
  tournamentId: string;
}) {
  const total = groups.reduce((s, g) => s + g.teams.length, 0);
  const [phase, setPhase] = useState<'idle' | 'shuffling' | 'revealing' | 'done'>('idle');
  const [revealed, setRevealed] = useState(0); // 已揭示的种子数

  useEffect(() => {
    if (phase !== 'shuffling') return;
    const t = setTimeout(() => {
      setPhase('revealing');
    }, 1400);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'revealing') return;
    if (revealed >= total) {
      const t = setTimeout(() => setPhase('done'), 600);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setRevealed((r) => r + 1), 380);
    return () => clearTimeout(t);
  }, [phase, revealed, total]);

  function start() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setRevealed(total); setPhase('done'); return; }
    setRevealed(0); setPhase('shuffling');
  }

  // 每个种子归属的组
  const seedOrder = groups.flatMap(g => g.teams.map(tm => tm.seed)).sort((a, b) => a - b);

  return (
    <div className="space-y-8">
      {phase === 'idle' && (
        <div className="py-10 text-center">
          <Icon name="grid" size={43} className="mx-auto mb-6 text-volt" />
          <Button size="lg" onClick={start}>
            揭晓赛事分组
          </Button>
          <p className="mt-3 font-numeric text-xs text-muted">
            共 {total} 支队伍 · {groups.length} 个小组 · 按种子序揭晓
          </p>
        </div>
      )}

      {phase === 'shuffling' && (
        <div className="py-14 text-center">
          <Icon name="grid" size={38} className="mx-auto text-volt" />
          <p className="mt-5 text-sm text-volt" role="status">正在准备分组结果…</p>
          <Button variant="ghost" className="mt-3" onClick={() => { setRevealed(total); setPhase('done'); }}>直接查看全部</Button>
        </div>
      )}

      {(phase === 'revealing' || phase === 'done') && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {groups.map((g) => (
              <Card key={g.name} className="!p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="clip-corner-sm bg-volt px-2 py-0.5 font-numeric text-xs font-semibold text-volt-ink">
                    {g.name}
                  </span>
                  <span className="font-numeric text-xs text-muted">
                    {g.teams.length} 队
                  </span>
                </div>
                <div className="space-y-1.5">
                  {g.teams.map((tm) => {
                    const shown = seedOrder.indexOf(tm.seed) < revealed;
                    return (
                      <div
                        key={tm.seed}
                        className={`flex items-center gap-2 px-3 py-2 text-sm transition-colors ${
                          shown ? 'pop-in border border-volt/30 bg-volt/[0.07]' : 'bg-surface-soft'
                        }`}
                      >
                        <span className="font-numeric text-xs font-semibold text-muted">
                          #{tm.seed}
                        </span>
                        {shown ? (
                          <span className="font-bold text-content">{tm.name}</span>
                        ) : (
                          <span className="font-numeric text-xs text-muted">待揭晓</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>

          {phase === 'done' ? (
            <div className="text-center">
              <p className="mb-4 font-numeric text-sm text-volt">
                分组已揭晓，赛场见。
              </p>
              <div className="flex justify-center gap-3">
                <Link
                  href={`/tournaments/${tournamentId}?tab=schedule`}
                  className="clip-corner bg-volt px-5 py-2.5 text-sm font-bold text-volt-ink transition-colors hover:brightness-110"
                >
                  查看赛程 →
                </Link>
                <Button variant="ghost" size="sm" onClick={start}>
                  重新播放
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-center text-sm text-muted" role="status">揭晓中 {revealed}/{total}<Button variant="ghost" className="ml-3" onClick={() => { setRevealed(total); setPhase('done'); }}>直接查看全部</Button></div>
          )}
        </>
      )}
    </div>
  );
}
