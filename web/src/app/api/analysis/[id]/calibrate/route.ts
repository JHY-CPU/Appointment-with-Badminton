import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { calibrateTask } from '@/lib/ai';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 三期：提交场地标定（4 角点），触发热图/步法/姿态分析 */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 标定会触发一次较重的洞察重算：每用户每分钟最多 10 次
  if (!rateLimit(`analysis:calibrate:${user.id}`, 10, 60 * 1000)) {
    return fail('标定操作过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const task = await db.analysisTask.findUnique({ where: { id } });
  if (!task) return fail('任务不存在', 404);
  if (task.userId !== user.id && user.role !== 'ADMIN') return fail('无权限', 403);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = body.points;
  if (!Array.isArray(raw) || raw.length !== 4) return fail('需要 4 个标定点');

  const points: [number, number][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length !== 2) return fail('标定点格式为 [x, y]');
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 10000 || y > 10000) {
      return fail('标定点坐标不合法');
    }
    points.push([x, y]);
  }

  return ok(await calibrateTask(id, points));
}
