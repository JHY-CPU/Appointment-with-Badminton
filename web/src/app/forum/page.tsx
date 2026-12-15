import Link from 'next/link';
import type { Metadata } from 'next';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { FORUM_CATEGORIES } from '@/lib/labels';
import { Empty } from '@/components/ui';
import { Icon } from '@/components/icons';

export const dynamic = 'force-dynamic';
// 讨论区带用户昵称等个人信息，不进搜索引擎
export const metadata: Metadata = { robots: { index: false, follow: true } };
const PAGE_SIZE = 30;

export default async function ForumPage({ searchParams }: { searchParams: Promise<{ category?: string; page?: string }> }) {
  const query = await searchParams;
  const { category } = query;
  const user = await getCurrentUser();
  const active = category && FORUM_CATEGORIES.includes(category as never) ? category : null;
  // 分页：以前固定只取最新 50 条，更早的帖子再也点不到
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const baseWhere = active ? { category: active } : {};
  // 置顶帖只在第 1 页出现；后面的页码从非置顶帖里取，跳过第 1 页已经显示过的条数
  const pinnedCount = page > 1 ? await db.post.count({ where: { ...baseWhere, pinned: true } }) : 0;
  const rows = await db.post.findMany({
    where: page > 1 ? { ...baseWhere, pinned: false } : baseWhere,
    include: { author: { select: { name: true } } },
    orderBy: [{ pinned: 'desc' }, { lastActivityAt: 'desc' }],
    skip: page > 1 ? Math.max(0, (page - 1) * PAGE_SIZE - pinnedCount) : 0,
    take: PAGE_SIZE + 1,
  });
  const posts = rows.slice(0, PAGE_SIZE);
  const hasMore = rows.length > PAGE_SIZE;
  const pageLink = (p: number) =>
    p <= 1
      ? active
        ? `/forum?category=${encodeURIComponent(active)}`
        : '/forum'
      : `/forum?${active ? `category=${encodeURIComponent(active)}&` : ''}page=${p}`;
  return <div>
    <div className="page-heading"><div><h1>球场之外，也有话聊。</h1><p>交流装备，分享练球心得，或是寻找下一场比赛的搭子。</p></div><Link href={user ? '/forum/new' : '/login?next=/forum/new'} className="button-link button-primary"><Icon name="plus" size={17} />发起讨论</Link></div>
    <div className="forum-layout"><section><nav className="event-filter" aria-label="讨论板块">{[null, ...FORUM_CATEGORIES].map(c => <Link key={c ?? 'all'} href={c ? `/forum?category=${encodeURIComponent(c)}` : '/forum'} className={active === c ? 'is-active' : ''} aria-current={active === c ? 'page' : undefined}>{c ?? '全部讨论'}</Link>)}</nav>
      {posts.length === 0 ? <Empty>这个板块还很安静。<br /><Link className="inline-flex min-h-11 items-center font-semibold text-volt hover:underline" href={user ? '/forum/new' : '/login?next=/forum/new'}>来聊第一个话题吧<Icon name="arrow" size={15} /></Link></Empty> : <ul className="overflow-hidden rounded-xl border border-edge bg-panel">{posts.map(p => <li key={p.id}><Link href={`/forum/${p.id}`} className="forum-row"><span className="avatar">{p.author.name.slice(0,1)}</span><div className="min-w-0 flex-1"><div className="mb-1 flex items-center gap-2"><span className="ui-badge bg-surface-muted text-subtle">{p.category}</span>{p.pinned && <span className="text-xs font-semibold text-volt">置顶讨论</span>}</div><h3 className="break-words">{p.title}</h3><p>{p.author.name} · 最近活跃于 {p.lastActivityAt.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</p></div><span className="forum-replies"><strong>{p.replyCount}</strong>回复</span></Link></li>)}</ul>}
      {(page > 1 || hasMore) && (
        <nav aria-label="帖子列表分页" className="mt-4 flex items-center justify-between font-numeric text-xs text-muted">
          {page > 1 ? (
            <Link href={pageLink(page - 1)} className="button-link">← 上一页</Link>
          ) : (
            <span />
          )}
          <span>第 {page} 页</span>
          {hasMore ? (
            <Link href={pageLink(page + 1)} className="button-link">下一页 →</Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </section><aside className="home-aside"><div className="aside-panel aside-rule"><Icon name="chat" size={28} /><h2>认识球友，从一句话开始。</h2><p>说清楚你的问题或想法，更容易收到有用的回复。分享个人体验时，也请尊重不同的意见。</p></div><div className="aside-panel"><h2>想约一场球？</h2><p>在约球页写下时间和水平，让合适的球友找到你。</p><Link href="/meetups" className="mt-3 inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-volt">去找球友<Icon name="arrow" size={15} /></Link></div></aside></div>
  </div>;
}
