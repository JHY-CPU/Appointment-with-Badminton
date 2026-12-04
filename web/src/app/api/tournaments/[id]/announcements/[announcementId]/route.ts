import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';

type Params = { params: Promise<{ id: string; announcementId: string }> };

/** 组织者/管理员：删除赛事公告 */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id: tournamentId, announcementId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);

  const announcement = await db.announcement.findUnique({ where: { id: announcementId } });
  if (!announcement || announcement.tournamentId !== tournamentId) return fail('公告不存在', 404);

  await db.announcement.delete({ where: { id: announcementId } });
  return ok({ deleted: true });
}
