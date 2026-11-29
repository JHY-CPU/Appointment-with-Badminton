import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

type Params = { params: Promise<{ id: string }> };

/** 删除单条通知（仅本人） */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const notification = await db.notification.findUnique({ where: { id } });
  if (!notification) return fail('通知不存在', 404);
  if (notification.userId !== user.id) return fail('只能删除自己的通知', 403);

  await db.notification.delete({ where: { id } });
  return ok({ deleted: true });
}
