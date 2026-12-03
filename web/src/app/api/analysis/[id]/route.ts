import { ok, fail, rejectLargeBody } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { verifyAiToken } from '@/lib/ai';

type Params = { params: Promise<{ id: string }> };

// AI 回调会带整份 result（回合列表等），放宽到 10MB
const MAX_CALLBACK_BODY = 10 * 1024 * 1024;

function parseResult(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 任务详情（所有者或管理员） */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) return fail('任务不存在', 404);
  // 绑定了赛事的分析视为公开分享（赛集体内容）；未绑定的仅本人/管理员可见
  const canView = task.userId === user.id || user.role === 'ADMIN' || Boolean(task.tournamentId);
  if (!canView) return fail('无权限查看', 403);

  return ok({
    id: task.id,
    filename: task.filename,
    status: task.status,
    progress: task.progress,
    result: parseResult(task.result),
    error: task.error,
    createdAt: task.createdAt.toISOString(),
  });
}

/** AI 服务回调（X-AI-Token 鉴权，写入进度与结果） */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  if (!verifyAiToken(req.headers.get('x-ai-token'))) return fail('invalid token', 401);

  const tooLarge = rejectLargeBody(req, MAX_CALLBACK_BODY);
  if (tooLarge) return tooLarge;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(body.status ?? '');
  if (!['PROCESSING', 'DONE', 'FAILED'].includes(status)) return fail('非法状态');

  const data: Record<string, unknown> = { status };
  if (typeof body.progress === 'number') data.progress = Math.max(0, Math.min(100, Math.round(body.progress)));
  if (typeof body.error === 'string') data.error = body.error.slice(0, 500);
  if (body.result !== undefined && body.result !== null) data.result = JSON.stringify(body.result);

  const task = await db.analysisTask.update({ where: { id }, data }).catch(() => null);
  if (!task) return fail('任务不存在', 404);
  return ok({ id: task.id, status: task.status });
}
