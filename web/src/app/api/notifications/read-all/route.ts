import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

/** 全部标记已读 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  const res = await db.notification.updateMany({
    where: { userId: user.id, read: false },
    data: { read: true },
  });
  return ok({ updated: res.count });
}
