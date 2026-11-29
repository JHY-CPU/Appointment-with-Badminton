import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { Card, Empty, SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  QUEUED: { label: '排队中', cls: 'bg-flash/15 text-flash' },
  PROCESSING: { label: '分析中', cls: 'bg-amber-400/15 text-amber-300' },
  DONE: { label: '已完成', cls: 'bg-volt/15 text-volt' },
  FAILED: { label: '失败', cls: 'bg-heat/15 text-heat' },
};

export default async function AnalysisListPage() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <p className="py-24 text-center text-sm text-slate-500">
        <Link href="/login" className="font-bold text-volt hover:underline">
          登录
        </Link>
        后使用视频分析
      </p>
    );
  }

  const tasks = await db.analysisTask.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">AI Analysis</p>
          <h1 className="mt-1 text-2xl font-black text-white">视频技战术分析</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            上传你的打球视频：自动追踪羽毛球 → 切分回合 → 统计击球次数与回合时长 → 生成精彩集锦。
            支持固定机位拍摄的 mp4/mov，单文件不超过 200MB。
          </p>
        </div>
        <Link
          href="/analysis/new"
          className="clip-corner-sm bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
        >
          ⬆ 上传视频
        </Link>
      </div>

      <Card className="border-l-2 border-l-volt">
        <h3 className="mb-2 font-black text-white">工作原理</h3>
        <p className="text-sm leading-6 text-slate-400">
          分析由独立的 AI 服务（ai/）完成：默认使用 OpenCV 快速追踪器，
          配置 TrackNetV3 权重后自动升级为深度学习精准追踪。
          上传后任务排队处理，页面数据实时刷新，完成后可回看每个回合的片段与集锦。
        </p>
      </Card>

      <SectionHeader en="My Tasks" zh="我的分析任务" />

      {tasks.length === 0 ? (
        <Empty>还没有分析任务，上传第一段打球视频吧！</Empty>
      ) : (
        <div className="space-y-1.5">
          {tasks.map((t) => {
            const s = STATUS_STYLE[t.status] ?? STATUS_STYLE.QUEUED;
            return (
              <Link
                key={t.id}
                href={`/analysis/${t.id}`}
                className="flex items-center gap-4 border border-edge bg-panel px-4 py-3 transition-colors hover:border-volt/50"
              >
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${s.cls}`}>
                  {t.status === 'PROCESSING' && (
                    <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
                  )}
                  {s.label}
                </span>
                <span className="truncate font-bold text-white">{t.filename || '未命名视频'}</span>
                {t.status === 'PROCESSING' && (
                  <span className="font-mono text-xs text-slate-400">{t.progress}%</span>
                )}
                <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-600">
                  {t.createdAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

