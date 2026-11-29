import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

/** 我的分析任务列表 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const tasks = await db.analysisTask.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  return ok(
    tasks.map((t) => ({
      id: t.id,
      filename: t.filename,
      status: t.status,
      progress: t.progress,
      createdAt: t.createdAt.toISOString(),
    })),
  );
}
