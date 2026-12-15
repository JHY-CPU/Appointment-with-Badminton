import { ok, fail, rejectLargeBody, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { aiHealth, removeTaskFiles, verifyAiToken } from '@/lib/ai';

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

/** 任务详情（所有者或管理员；绑定了赛事的分析对所有登录用户可见） */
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

/**
 * 删除任务（仅所有者或管理员）：删除数据库记录、上传的视频与分析产物。
 * AI 服务仍在分析的任务不能删除，避免分析线程往已删除的目录里继续写文件。
 */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) return fail('任务不存在', 404);
  if (task.userId !== user.id && user.role !== 'ADMIN') return fail('无权限', 403);

  if (task.status === 'PROCESSING' || task.status === 'DISPATCHING') {
    const health = await aiHealth();
    // AI 服务可达但无法确认任务是否仍在运行（旧版本未上报）时，按仍在运行处理
    if (health.ok && (health.activeTaskIds === null || health.activeTaskIds.includes(task.id))) {
      return fail('任务正在分析中，请等待完成后再删除', 409);
    }
  }

  await db.analysisTask.delete({ where: { id } });
  await removeTaskFiles(task);
  return ok({ deleted: true });
}

/** AI 服务回调（X-AI-Token 鉴权，写入进度与结果） */
async function __PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  if (!verifyAiToken(req.headers.get('x-ai-token'))) return fail('invalid token', 401);

  const tooLarge = rejectLargeBody(req, MAX_CALLBACK_BODY);
  if (tooLarge) return tooLarge;

  const body = await readJson(req, MAX_CALLBACK_BODY);
  const status = String(body.status ?? '');
  if (!['PROCESSING', 'DONE', 'FAILED'].includes(status)) return fail('非法状态');

  const existing = await db.analysisTask.findUnique({ where: { id }, select: { status: true } });
  if (!existing) return fail('任务不存在', 404);

  // 状态机：已完成的任务不能被 FAILED 回退——重新标定失败时只记录失败原因，
  // 保留基础分析结果（重新标定会先置 PROCESSING 再回到 DONE，这条路径是允许的）。
  const nextStatus = existing.status === 'DONE' && status === 'FAILED' ? 'DONE' : status;
  const data: Record<string, unknown> = { status: nextStatus };
  if (typeof body.progress === 'number') data.progress = Math.max(0, Math.min(100, Math.round(body.progress)));
  // 失败原因只在 FAILED / 「已完成但标定失败」时有意义，其余回调一并清空
  data.error = typeof body.error === 'string' ? body.error.slice(0, 500) : '';
  if (body.result !== undefined && body.result !== null) data.result = JSON.stringify(body.result);

  const task = await db.analysisTask.update({ where: { id }, data }).catch(() => null);
  if (!task) return fail('任务不存在', 404);
  return ok({ id: task.id, status: task.status });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
