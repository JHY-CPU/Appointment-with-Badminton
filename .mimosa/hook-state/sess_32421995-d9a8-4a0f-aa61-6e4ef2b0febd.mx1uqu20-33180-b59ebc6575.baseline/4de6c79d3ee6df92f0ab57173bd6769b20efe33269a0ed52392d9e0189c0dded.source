import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import AnalysisView from './analysis-view';

export const dynamic = 'force-dynamic';

export default async function AnalysisTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) notFound();
  // 绑定了赛事的分析为公开分享内容（赛事详情页可见），未绑定的仅本人/管理员
  const allowed = !!user && (user.id === task.userId || user.role === 'ADMIN' || Boolean(task.tournamentId));
  if (!allowed) {
    return (
      <p className="py-24 text-center font-mono text-sm uppercase tracking-[0.3em] text-slate-500">
        ⛔ 仅任务所有者可查看
      </p>
    );
  }

  return (
    <AnalysisView
      initial={{
        id: task.id,
        filename: task.filename,
        status: task.status,
        progress: task.progress,
        result: task.result ? JSON.parse(task.result) : null,
        error: task.error,
        createdAt: task.createdAt.toISOString(),
      }}
    />
  );
}
