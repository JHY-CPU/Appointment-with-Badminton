import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { Card, Empty } from '@/components/ui';
import { PostActions, ReplyDelete, ReplyForm } from './forum-client';

export const dynamic = 'force-dynamic';

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await db.post.findUnique({
    where: { id },
    include: {
      author: { select: { id: true, name: true } },
      replies: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!post) notFound();
  const user = await getCurrentUser();
  const canManage = !!user && (user.id === post.authorId || user.role === 'ADMIN');

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/forum" className="inline-block font-mono text-xs text-slate-500 hover:text-volt">
        ← 返回讨论区
      </Link>

      {/* 帖子主体 */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="clip-corner-sm bg-white/5 px-2 py-0.5 text-[11px] font-bold text-flash">
            {post.category}
          </span>
          {post.pinned && <span className="text-volt">📌 置顶</span>}
          <span className="ml-auto">
            {canManage && <PostActions postId={post.id} />}
          </span>
        </div>
        <h1 className="mt-3 text-xl font-black leading-snug text-white">{post.title}</h1>
        <p className="mt-2 font-mono text-xs text-slate-500">
          {post.author.name} · {post.createdAt.toLocaleString('zh-CN')}
        </p>
        <div className="mt-5 whitespace-pre-wrap break-words text-sm leading-7 text-slate-300">
          {post.content}
        </div>
      </Card>

      {/* 回帖列表 */}
      <div className="space-y-3">
        <h2 className="font-black text-white">
          回帖（{post.replies.length}）
        </h2>
        {post.replies.length === 0 && <Empty>还没有回帖，抢个沙发！</Empty>}
        {post.replies.map((r, i) => (
          <div key={r.id} className="border border-edge bg-panel px-5 py-3.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-[10px] text-slate-600">#{i + 1}</span>
              <span className="font-bold text-slate-200">{r.author.name}</span>
              <span className="font-mono text-[10px] text-slate-600">
                {r.createdAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
              {user && (user.id === r.authorId || user.role === 'ADMIN') && (
                <span className="ml-auto">
                  <ReplyDelete replyId={r.id} />
                </span>
              )}
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-300">
              {r.content}
            </p>
          </div>
        ))}
      </div>

      {/* 回帖表单 */}
      <Card className="p-6">
        <h3 className="mb-3 font-black text-white">发表回帖</h3>
        {user ? (
          <ReplyForm postId={post.id} />
        ) : (
          <p className="text-sm text-slate-500">
            <Link href="/login" className="font-bold text-volt hover:underline">
              登录
            </Link>
            后参与讨论
          </p>
        )}
      </Card>
    </div>
  );
}
