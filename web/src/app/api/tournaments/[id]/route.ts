import type { NextRequest } from 'next/server';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { requireTournamentAdmin, isTournamentAdmin } from '@/lib/access';
import { db } from '@/lib/db';
import { loadTournamentBundle } from '@/lib/tournament/dto';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  // 学号脱敏：只有组织者/管理员在接口里能看到学号，公开访问一律返回 null
  const user = await getCurrentUser();
  const t = await db.tournament.findUnique({ where: { id } });
  if (!t) return fail('赛事不存在', 404);
  const isOrganizer = isTournamentAdmin(t, user);
  const bundle = await loadTournamentBundle(id, { includeStudentIds: isOrganizer });
  if (!bundle) return fail('赛事不存在', 404);
  return ok({ ...bundle, isOrganizer });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await requireTournamentAdmin(id);
  if (!ctx) return fail('无权限或赛事不存在', 403);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? '');
  const t = ctx.tournament;

  const transitions: Record<string, { from: string[]; to: string; guard?: string }> = {
    'close-registration': { from: ['REGISTRATION'], to: 'GROUPING' },
    reopen: { from: ['GROUPING'], to: 'REGISTRATION' },
    start: { from: ['SCHEDULED'], to: 'IN_PROGRESS' },
    finish: { from: ['IN_PROGRESS'], to: 'FINISHED' },
  };
  const rule = transitions[action];
  if (!rule) return fail('未知操作');
  if (!rule.from.includes(t.status)) return fail(`当前状态（${t.status}）不允许该操作`);

  if (action === 'reopen') {
    const matchCount = await db.match.count({ where: { tournamentId: id } });
    if (matchCount > 0) return fail('已生成赛程，无法重新开放报名');
  }
  if (action === 'finish') {
    const unfinished = await db.match.count({
      where: { tournamentId: id, status: { in: ['READY', 'IN_PROGRESS', 'PENDING'] } },
    });
    if (unfinished > 0 && body.force !== true) {
      return fail(`还有 ${unfinished} 场未结束。确认强制完赛请携带 force 标记`);
    }
  }

  await db.tournament.update({ where: { id }, data: { status: rule.to } });
  return ok({ status: rule.to });
}
