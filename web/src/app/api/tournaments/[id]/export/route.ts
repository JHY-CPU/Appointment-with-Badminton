import { fail } from '@/lib/api';
import { isTournamentAdmin } from '@/lib/access';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { tournamentWorkbook } from '@/lib/export';

type Params = { params: Promise<{ id: string }> };

/** 赛事成绩册导出（需登录，且仅赛事组织者/系统管理员） */
export async function GET(_req: Request, { params }: Params) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const { id } = await params;
  const tournament = await db.tournament.findUnique({ where: { id } });
  if (!tournament) return fail('赛事不存在', 404);
  if (!isTournamentAdmin(tournament, user)) {
    return fail('仅赛事组织者可导出成绩册', 403);
  }

  let result;
  try {
    result = await tournamentWorkbook(id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : '导出失败', 404);
  }

  return new Response(new Uint8Array(result.buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="schedule.xlsx"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    },
  });
}
