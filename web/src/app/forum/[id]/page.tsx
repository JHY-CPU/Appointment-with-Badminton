import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { Card, Empty } from '@/components/ui';
import { PinButton, PostActions, PostBody, ReplyDelete, ReplyForm, ReportButton } from './forum-client';

export const dynamic = 'force-dynamic';
// 帖子带用户昵称等个人信息，不进搜索引擎
export const metadata: Metadata = { robots: { index: false, follow: true } };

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
  const canPin = user?.role === 'ADMIN';
  // 已登录且不是作者本人才能举报
  const canReport = !!user && user.id !== post.authorId;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/forum" className="inline-block font-numeric text-xs text-muted hover:text-volt">
        ← 返回讨论区
      </Link>

      {/* 帖子主体 */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="clip-corner-sm bg-surface-muted px-2 py-0.5 text-xs font-bold text-flash">
            {post.category}
          </span>
          {post.pinned && <span className="text-volt">置顶</span>}
          <span className="ml-auto flex flex-wrap items-center gap-1">
            {canPin && <PinButton postId={post.id} pinned={post.pinned} />}
            {canReport && <ReportButton postId={post.id} />}
            {canManage && <PostActions postId={post.id} />}
          </span>
        </div>
        <PostBody postId={post.id} title={post.title} content={post.content} canEdit={canManage}>
          <span className="font-numeric text-xs text-muted">
            {post.author.name} · {post.createdAt.toLocaleString('zh-CN')}
          </span>
        </PostBody>
      </Card>

      {/* 回帖列表 */}
      <div className="space-y-3">
        <h2 className="font-semibold text-content">
          回帖（{post.replies.length}）
        </h2>
        {post.replies.length === 0 && <Empty>还没有回帖，抢个沙发！</Empty>}
        {post.replies.map((r, i) => (
          <div key={r.id} className="border border-edge bg-panel px-5 py-3.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-numeric text-xs text-muted">#{i + 1}</span>
              <span className="font-bold text-content">{r.author.name}</span>
              <span className="font-numeric text-xs text-muted">
                {r.createdAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
              {user && (user.id === r.authorId || user.role === 'ADMIN') && (
                <span className="ml-auto">
                  <ReplyDelete replyId={r.id} />
                </span>
              )}
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-subtle">
              {r.content}
            </p>
          </div>
        ))}
      </div>

      {/* 回帖表单 */}
      <Card className="p-6">
        <h3 className="mb-3 font-semibold text-content">发表回帖</h3>
        {user ? (
          <ReplyForm postId={post.id} />
        ) : (
          <p className="text-sm text-muted">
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
