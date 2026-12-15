import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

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

/**
 * 编辑帖子（作者或管理员）/ 置顶与取消置顶（仅管理员）。
 * 置顶字段以前只在数据模型里有，没有任何入口能设置。
 */
async function __PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  const post = await db.post.findUnique({ where: { id } });
  if (!post) return fail('帖子不存在', 404);

  const body = await readJson(req) as Record<string, unknown>;
  if (typeof body.pinned === 'boolean') {
    if (user.role !== 'ADMIN') return fail('仅管理员可以置顶', 403);
    await db.post.update({ where: { id }, data: { pinned: body.pinned } });
    return ok({ pinned: body.pinned });
  }

  if (post.authorId !== user.id && user.role !== 'ADMIN') return fail('只能编辑自己的帖子', 403);
  if (!rateLimit(`forum:edit:${user.id}`, 20, 60 * 1000)) {
    return fail('编辑过于频繁，请稍后再试', 429);
  }
  const title = String(body.title ?? '').trim();
  const content = String(body.content ?? '').trim();
  if (!title || title.length > 80) return fail('标题需为 1-80 字');
  if (!content || content.length > 5000) return fail('内容需为 1-5000 字');
  await db.post.update({ where: { id }, data: { title, content } });
  return ok({ updated: true });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
