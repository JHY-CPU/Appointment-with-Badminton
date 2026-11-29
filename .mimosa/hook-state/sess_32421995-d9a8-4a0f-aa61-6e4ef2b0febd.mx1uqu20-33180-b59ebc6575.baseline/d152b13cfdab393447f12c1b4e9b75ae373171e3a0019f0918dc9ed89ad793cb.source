import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadTournamentBundle } from '@/lib/tournament/dto';
import DrawCeremony from './draw-ceremony';

export const dynamic = 'force-dynamic';

/** 公开抽签仪式页（免登录，可分享） */
export default async function DrawPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bundle = await loadTournamentBundle(id);
  if (!bundle) notFound();
  const { tournament, teams, groups } = bundle;

  if (tournament.format !== 'GROUP_KNOCKOUT' || groups.length === 0) {
    return (
      <p className="py-24 text-center text-sm text-slate-500">
        该赛事不是小组赛制或尚未生成抽签
      </p>
    );
  }

  const groupData = groups.map((g) => ({
    name: g.name,
    teams: teams
      .filter((tm) => tm.groupId === g.id)
      .sort((a, b) => a.seed - b.seed)
      .map((tm) => ({ seed: tm.seed, name: tm.name })),
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Link href={`/tournaments/${id}`} className="inline-block font-mono text-xs text-slate-500 hover:text-volt">
        ← 返回赛事
      </Link>
      <div className="text-center">
        <p className="text-[10px] font-black uppercase tracking-[0.35em] text-volt">The Draw Ceremony</p>
        <h1 className="mt-2 text-3xl font-black text-white">{tournament.name} · 抽签仪式</h1>
        <p className="mt-2 text-sm text-slate-400">
          按水平分蛇形分组 · 种子序依次揭晓 · 结果与赛程页实时同步
        </p>
      </div>
      <DrawCeremony groups={groupData} tournamentId={id} />
    </div>
  );
}
