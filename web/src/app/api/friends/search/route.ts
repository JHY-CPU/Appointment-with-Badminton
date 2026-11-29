import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';

/** 搜索用户（按姓名/学号模糊匹配），并标注与我的关系状态 */
export async function GET(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return ok({ results: [] });

  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  if (q.length < 1) return ok({ results: [] });

  const users = await db.user.findMany({
    where: {
      OR: [{ name: { contains: q } }, { studentId: { contains: q } }],
      id: { not: me.id },
    },
    select: { id: true, name: true, studentId: true },
    take: 10,
  });

  const rels = await db.friendship.findMany({
    where: { OR: [{ requesterId: me.id }, { addresseeId: me.id }] },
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
    return { id: u.id, name: u.name, studentId: u.studentId, relation };
  });

  return ok({ results });
}
