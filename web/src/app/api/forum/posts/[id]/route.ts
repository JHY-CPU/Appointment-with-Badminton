import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

type Params = { params: Promise<{ id: string }> };

/** 帖子详情（含全部回帖） */
export async function GET(_req: Request, { params }: Params) {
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
  if (!post) return fail('帖子不存在', 404);

  return ok({
    id: post.id,
    title: post.title,
    content: post.content,
    category: post.category,
    pinned: post.pinned,
    authorId: post.authorId,
    authorName: post.author.name,
    replyCount: post.replyCount,
    createdAt: post.createdAt.toISOString(),
    replies: post.replies.map((r) => ({
      id: r.id,
      content: r.content,
      authorId: r.authorId,
      authorName: r.author.name,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

/** 删除帖子（作者或管理员，级联删除回帖） */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  const post = await db.post.findUnique({ where: { id } });
  if (!post) return fail('帖子不存在', 404);
  if (post.authorId !== user.id && user.role !== 'ADMIN') return fail('只能删除自己的帖子', 403);
  await db.post.delete({ where: { id } });
  return ok({ deleted: true });
}
