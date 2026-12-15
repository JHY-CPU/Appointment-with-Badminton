import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { notifyPostReplied } from '@/lib/notify';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 回帖 */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 10 条回复，防刷屏
  if (!rateLimit(`forum:reply:${user.id}`, 10, 60 * 1000)) {
    return fail('回帖过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const post = await db.post.findUnique({ where: { id } });
  if (!post) return fail('帖子不存在', 404);

  const body = await readJson(req) as Record<string, unknown>;
  const content = String(body.content ?? '').trim();
  if (!content || content.length > 2000) return fail('回帖内容需为 1-2000 字');

  const reply = await db.$transaction(async (tx) => {
    const r = await tx.reply.create({
      data: { postId: id, authorId: user.id, content },
    });
    await tx.post.update({
      where: { id },
      data: { replyCount: { increment: 1 }, lastActivityAt: new Date() },
    });
    return r;
  });

  // 通知楼主（自己回复自己不通知）
  if (post.authorId !== user.id) {
    await notifyPostReplied({
      postAuthorId: post.authorId,
      replierName: user.name,
      postId: id,
      postTitle: post.title,
    });
  }

  return ok({ id: reply.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
