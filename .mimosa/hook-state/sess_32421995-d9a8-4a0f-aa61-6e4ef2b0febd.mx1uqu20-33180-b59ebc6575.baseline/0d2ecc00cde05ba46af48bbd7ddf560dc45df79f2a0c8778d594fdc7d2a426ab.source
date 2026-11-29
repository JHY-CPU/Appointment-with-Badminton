import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { dispatchTask } from '@/lib/ai';

type Params = { params: Promise<{ id: string }> };

/** 调度任务到 AI 服务（QUEUED 状态的任务页加载时自动触发，也可手动重试） */
export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) return fail('任务不存在', 404);
  if (task.userId !== user.id && user.role !== 'ADMIN') return fail('无权限', 403);

  return ok(await dispatchTask(id));
}
