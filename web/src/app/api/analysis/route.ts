import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

const PAGE_SIZE = 30;

/** 我的分析任务列表（按创建时间倒序分页，?page= 从 1 开始） */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const page = Math.max(1, Number(new URL(req.url).searchParams.get('page') ?? 1) || 1);
  const tasks = await db.analysisTask.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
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
