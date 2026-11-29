'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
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
    setRevealed(0);
    setPhase('shuffling');
  }

  // 每个种子归属的组
  const seedToGroup = new Map<number, string>();
  for (const g of groups) {
    for (const tm of g.teams) seedToGroup.set(tm.seed, g.name);
  }

  return (
    <div className="space-y-8">
      {phase === 'idle' && (
        <div className="py-10 text-center">
          <div className="mb-6 text-6xl">🎬</div>
          <Button size="lg" onClick={start}>
            开始抽签
          </Button>
          <p className="mt-3 font-mono text-xs text-slate-500">
            共 {total} 支队伍 · {groups.length} 个小组 · 按种子序揭晓
          </p>
        </div>
      )}

      {phase === 'shuffling' && (
        <div className="py-14 text-center">
          <div className="mx-auto flex w-fit items-center gap-2">
            {['🏸', '🏸', '🏸'].map((c, i) => (
              <span
                key={i}
                className="inline-block animate-bounce text-4xl"
                style={{ animationDelay: `${i * 0.15}s`, animationDuration: '0.7s' }}
              >
                {c}
              </span>
            ))}
          </div>
          <p className="mt-5 font-mono text-sm uppercase tracking-[0.3em] text-volt">
            Drawing lots…
          </p>
        </div>
      )}

      {(phase === 'revealing' || phase === 'done') && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {groups.map((g) => (
              <Card key={g.name} className="!p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="clip-corner-sm bg-volt px-2 py-0.5 font-mono text-xs font-black text-volt-ink">
                    {g.name}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                    {g.teams.length} 队
                  </span>
                </div>
                <div className="space-y-1.5">
                  {g.teams.map((tm) => {
                    const shown = tm.seed <= revealed;
                    return (
                      <div
                        key={tm.seed}
                        className={`flex items-center gap-2 px-3 py-2 text-sm transition-all ${
                          shown ? 'pop-in border border-volt/30 bg-volt/[0.07]' : 'opacity-30'
                        }`}
                      >
                        <span className="font-mono text-[10px] font-black text-slate-500">
                          #{tm.seed}
                        </span>
                        {shown ? (
                          <span className="font-bold text-white">{tm.name}</span>
                        ) : (
                          <span className="font-mono text-xs text-slate-600">???</span>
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
              <p className="mb-4 font-mono text-sm uppercase tracking-[0.3em] text-volt">
                ✓ 抽签完成 · Good Luck!
              </p>
              <div className="flex justify-center gap-3">
                <Link
                  href={`/tournaments/${tournamentId}?tab=schedule`}
                  className="clip-corner bg-volt px-5 py-2.5 text-sm font-bold text-volt-ink transition-all hover:brightness-110"
                >
                  查看赛程 →
                </Link>
                <Button variant="ghost" size="sm" onClick={start}>
                  ↺ 重新播放
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-center font-mono text-xs text-slate-500">
              揭晓中 {revealed}/{total}
            </div>
          )}
        </>
      )}
    </div>
  );
}
