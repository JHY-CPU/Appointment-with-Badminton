import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { FORUM_CATEGORIES } from '@/lib/labels';
import { Card, Empty } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function ForumPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category } = await searchParams;
  const user = await getCurrentUser();
  const active = category && FORUM_CATEGORIES.includes(category as never) ? category : null;

  const posts = await db.post.findMany({
    where: active ? { category: active } : {},
    include: { author: { select: { name: true } } },
    orderBy: [{ pinned: 'desc' }, { lastActivityAt: 'desc' }],
    take: 50,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Community</p>
          <h1 className="mt-1 text-2xl font-black text-white">讨论区</h1>
          <p className="mt-2 text-sm text-slate-400">约球搭子、装备心得、赛事组织——都在这里聊。</p>
        </div>
        {user && (
          <Link
            href="/forum/new"
            className="clip-corner-sm bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
          >
            ✏️ 发帖
          </Link>
        )}
      </div>

      {/* 板块 tabs */}
      <div className="flex flex-wrap gap-2">
        <Link
          href="/forum"
          className={`clip-corner-sm px-3.5 py-1.5 text-xs font-bold transition-all ${
            !active ? 'bg-volt text-volt-ink' : 'border border-edge bg-panel text-slate-400 hover:border-volt/50 hover:text-volt'
          }`}
        >
          全部
        </Link>
        {FORUM_CATEGORIES.map((c) => (
          <Link
            key={c}
            href={`/forum?category=${encodeURIComponent(c)}`}
            className={`clip-corner-sm px-3.5 py-1.5 text-xs font-bold transition-all ${
              active === c
                ? 'bg-volt text-volt-ink'
                : 'border border-edge bg-panel text-slate-400 hover:border-volt/50 hover:text-volt'
            }`}
          >
            {c}
          </Link>
        ))}
      </div>

      {/* 帖子列表 */}
      <Card className="!p-0">
        {posts.length === 0 ? (
          <div className="p-2">
            <Empty>还没有帖子，来发第一帖吧！</Empty>
          </div>
        ) : (
          <ul>
            {posts.map((p, i) => (
              <li key={p.id}>
                <Link
                  href={`/forum/${p.id}`}
                  className={`flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-volt/[0.04] ${
                    i !== posts.length - 1 ? 'border-b border-edge/60' : ''
                  }`}
                >
                  <span className="clip-corner-sm shrink-0 bg-white/5 px-2 py-0.5 text-[11px] font-bold text-flash">
                    {p.category}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-bold text-white">
                      {p.pinned && <span className="mr-1.5 text-volt">📌</span>}
                      {p.title}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {p.author.name} · {p.replyCount} 回复
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-600">
                    {p.lastActivityAt.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
