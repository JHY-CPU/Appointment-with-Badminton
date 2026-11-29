import { ok, fail } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { generateSchedule, GenerateError } from '@/lib/tournament/generate';

type Params = { params: Promise<{ id: string }> };

/** 组织者：生成赛程（循环/淘汰赛为全部赛程；小组赛制生成分组+小组赛） */
export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const ctx = await requireTournamentAdmin(id);
  if (!ctx) return fail('无权限', 403);

  try {
    const result = await generateSchedule(id);
    return ok(result);
  } catch (e) {
    if (e instanceof GenerateError) return fail(e.message);
    throw e;
  }
}
