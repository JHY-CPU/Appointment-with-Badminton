import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';

/** 学号脱敏：保留前 4 位和后 2 位 */
function maskStudentId(studentId: string | null): string | null {
  if (!studentId) return studentId;
  if (studentId.length <= 6) return '******';
  return `${studentId.slice(0, 4)}${'*'.repeat(studentId.length - 6)}${studentId.slice(-2)}`;
}

/**
 * 搜索用户（按姓名模糊匹配 / 学号精确匹配），并标注与我的关系状态。
 * 学号不做模糊匹配、结果里的学号对非好友脱敏：否则换个前缀多搜几次就能把全校学号枚举出来。
 */
export async function GET(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return ok({ results: [] });
  if (!rateLimit(`friends:search:${me.id}`, 30, 60 * 1000)) {
    return fail('搜索过于频繁，请稍后再试', 429);
  }

  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 32);
  // 至少输入 2 个字：单字搜索（比如一个常见的姓）等于随机列出用户
  if (q.length < 2) return ok({ results: [] });

  const users = await db.user.findMany({
    where: {
      OR: [{ name: { contains: q } }, { studentId: q }],
      id: { not: me.id },
    },
    select: { id: true, name: true, studentId: true },
    take: 10,
  });

  // 只看「已是好友」和「待处理」的关系；已拒绝的记录不算关系（再次申请时服务端会提示冷静期）
  const rels = await db.friendship.findMany({
    where: {
      status: { in: ['ACCEPTED', 'PENDING'] },
      OR: [{ requesterId: me.id }, { addresseeId: me.id }],
    },
  });

  const results = users.map((u) => {
    const rel = rels.find(
      (r) =>
        (r.requesterId === u.id || r.addresseeId === u.id),
    );
    let relation: 'none' | 'friends' | 'pending_in' | 'pending_out' = 'none';
    if (rel) {
      if (rel.status === 'ACCEPTED') relation = 'friends';
      else relation = rel.requesterId === me.id ? 'pending_out' : 'pending_in';
    }
    // 学号只对好友完整显示；对方是用完整学号搜出来的，本人本来就知道，照常显示
    const studentId = relation === 'friends' || u.studentId === q ? u.studentId : maskStudentId(u.studentId);
    return { id: u.id, name: u.name, studentId, relation };
  });

  return ok({ results });
}
