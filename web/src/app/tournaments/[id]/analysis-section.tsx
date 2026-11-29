import Link from 'next/link';
import { db } from '@/lib/db';
import { Badge, Card, Empty } from '@/components/ui';

/** 赛事详情页「技战术分析」tab：展示绑定到本赛事的公开分析 */
export default async function AnalysisSection({ tournamentId }: { tournamentId: string }) {
  const tasks = await db.analysisTask.findMany({
    where: { tournamentId, status: 'DONE' },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  if (tasks.length === 0) {
    return (
      <Empty>
        还没有技战术分析——去「视频分析」上传打球视频并关联赛事，分析完成后就会展示在这里
      </Empty>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {tasks.map((t) => {
        let rallyCount = 0;
        let totalHits = 0;
        try {
          const r = JSON.parse(t.result) as { rallyCount?: number; totalHits?: number };
          rallyCount = r.rallyCount ?? 0;
          totalHits = r.totalHits ?? 0;
        } catch {
          // 忽略解析失败
        }
        return (
          <Link key={t.id} href={`/analysis/${t.id}`} className="block">
            <Card className="transition-all hover:-translate-y-1 hover:border-volt/60">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-black text-white">{t.filename || '未命名视频'}</h3>
                <Badge color="green">已完成</Badge>
              </div>
              <p className="mt-2 font-mono text-xs text-slate-400">
                分析师 {t.user.name} · {t.createdAt.toLocaleDateString('zh-CN')}
              </p>
              <div className="mt-3 flex gap-4 font-mono text-sm">
                <span className="text-volt">
                  {rallyCount} <span className="text-xs text-slate-500">回合</span>
                </span>
                <span className="text-flash">
                  {totalHits} <span className="text-xs text-slate-500">击球</span>
                </span>
              </div>
              <p className="mt-3 font-mono text-[10px] uppercase tracking-widest text-flash">
                查看回放与洞察 →
              </p>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}
