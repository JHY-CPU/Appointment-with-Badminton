import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

/** 管理员：按姓名 / 邮箱 / 学号查找用户（用于忘记密码时重置） */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可操作', 403);
  if (!rateLimit(`admin:users:${user.id}`, 60, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 50);
  if (!q) return ok([]);

  const users = await db.user.findMany({
    where: { OR: [{ name: { contains: q } }, { email: { contains: q } }, { studentId: { contains: q } }] },
    select: { id: true, name: true, email: true, studentId: true, role: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return ok(users.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })));
}
