import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';
import { notify } from '@/lib/notify';

type Params = { params: Promise<{ id: string }> };

/** 举报帖子：通知全部管理员（同一用户对同一帖只通知一次） */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`forum:report:${user.id}`, 5, 60 * 60 * 1000)) {
    return fail('举报过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
  const reason = String(body.reason ?? '').trim().slice(0, 200);
  if (!reason) return fail('请填写举报原因');

  const post = await db.post.findUnique({
    where: { id },
    select: { id: true, title: true, authorId: true },
  });
  if (!post) return fail('帖子不存在', 404);
  if (post.authorId === user.id) return fail('不能举报自己的帖子');

  const admins = await db.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
  for (const a of admins) {
    await notify({
      userId: a.id,
      type: 'FORUM_REPORTED',
      title: '帖子被举报',
      body: `「${post.title.slice(0, 30)}」：${reason}（举报人：${user.name}）`,
      link: `/forum/${post.id}`,
      dedupeKey: `post-report-${post.id}-${user.id}`,
    });
  }
  return ok({ reported: true }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
