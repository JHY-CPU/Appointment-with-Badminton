import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

/** 全部标记已读 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 前端进入通知中心会触发一次，每用户每分钟 60 次足够（防循环调用打库）
  if (!rateLimit(`notifications:read-all:${user.id}`, 60, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const res = await db.notification.updateMany({
    where: { userId: user.id, read: false },
    data: { read: true },
  });
  return ok({ updated: res.count });
}
