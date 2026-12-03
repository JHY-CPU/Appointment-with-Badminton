import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { dispatchTask } from '@/lib/ai';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 调度任务到 AI 服务（QUEUED 状态的任务页加载时自动触发，也可手动重试） */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 30 次；页面加载自动触发 + 手动重试共用额度
  if (!rateLimit(`analysis:dispatch:${user.id}`, 30, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) return fail('任务不存在', 404);
  if (task.userId !== user.id && user.role !== 'ADMIN') return fail('无权限', 403);

  return ok(await dispatchTask(id));
}
