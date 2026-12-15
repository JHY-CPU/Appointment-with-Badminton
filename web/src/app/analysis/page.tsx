import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { QueuedDispatcher } from './queued-dispatcher';
import { db } from '@/lib/db';
import { Empty, SectionHeader } from '@/components/ui';
import { Icon } from '@/components/icons';

export const dynamic = 'force-dynamic';
const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  QUEUED: { label: '排队中', cls: 'bg-flash/10 text-flash' },
  DISPATCHING: { label: '排队中', cls: 'bg-flash/10 text-flash' },
  PROCESSING: { label: '分析中', cls: 'bg-amber-400/15 text-amber-300' },
  DONE: { label: '已完成', cls: 'bg-volt/10 text-volt' },
  FAILED: { label: '分析失败', cls: 'bg-heat/10 text-heat' },
};

const PAGE_SIZE = 30;

export default async function AnalysisListPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await getCurrentUser();
  const page = Math.max(1, Math.floor(Number((await searchParams).page)) || 1);
  // 多取一条判断是否还有下一页
  const rows = user
    ? await db.analysisTask.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE + 1 })
    : [];
  const tasks = rows.slice(0, PAGE_SIZE);
  const hasMore = rows.length > PAGE_SIZE;
  return <div className="space-y-8"><div className="page-heading"><div><h1>好球，值得再看一遍。</h1><p>上传打球视频，回看每个回合，在复盘中发现下一次进步。</p></div><Link href={user ? '/analysis/new' : '/login?next=/analysis/new'} className="button-link button-primary"><Icon name="upload" size={17} />上传视频</Link></div>
    <section className="analysis-overview"><div><Icon name="video" size={30} className="mb-5 text-volt" /><h2>从一段录像，到一场复盘。</h2><p>适合固定机位拍摄的 mp4 / mov 视频，单个文件不超过 200MB。保持球场完整入镜，球与球员清晰可见，有助于获得更好的分析结果。</p></div><div className="analysis-steps"><div><Icon name="upload" /><span>上传录像，等待分析完成</span></div><div><Icon name="racket" /><span>查看回合切分、击球次数与时长</span></div><div><Icon name="video" /><span>回看回合片段与精彩集锦</span></div></div></section>
    <section><SectionHeader en="Tasks" zh="我的视频复盘" right={<span className="text-muted">{tasks.length} 个任务</span>} />
      {user && <QueuedDispatcher taskIds={tasks.filter((t) => t.status === 'QUEUED' || t.status === 'DISPATCHING').map((t) => t.id)} />}
      {!user ? <Empty>登录后上传视频，保存你的复盘记录。<Link href="/login?next=/analysis" className="button-link button-primary mt-4">登录后开始<Icon name="arrow" size={15} /></Link></Empty> : tasks.length === 0 ? <Empty>还没有复盘记录。<br /><Link href="/analysis/new" className="inline-flex min-h-11 items-center gap-2 font-semibold text-volt">上传第一段打球视频<Icon name="arrow" size={15} /></Link></Empty> : <ul className="overflow-hidden rounded-xl border border-edge bg-panel divide-y divide-edge">{tasks.map(t => { const s = STATUS_STYLE[t.status] ?? STATUS_STYLE.QUEUED; return <li key={t.id}><Link href={`/analysis/${t.id}`} className="flex flex-wrap items-center gap-4 p-5 hover:bg-surface-soft"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-volt"><Icon name="video" size={23} /></span><span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold">{t.filename || '未命名视频'}</strong><span className="mt-1 block text-xs text-muted">{t.createdAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></span><span className={`ui-badge ${s.cls}`}>{s.label}{t.status === 'PROCESSING' ? ` ${t.progress}%` : ''}</span><Icon name="arrow" size={17} className="text-muted" /></Link></li>; })}</ul>}
      {tasks.length > 0 && (page > 1 || hasMore) && (
        <nav aria-label="任务列表分页" className="mt-4 flex items-center justify-between font-numeric text-xs text-muted">
          {page > 1 ? (
            <Link href={page > 2 ? `/analysis?page=${page - 1}` : '/analysis'} className="button-link">← 上一页</Link>
          ) : (
            <span />
          )}
          <span>第 {page} 页</span>
          {hasMore ? (
            <Link href={`/analysis?page=${page + 1}`} className="button-link">下一页 →</Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </section></div>;
}
