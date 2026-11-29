import { ok, fail } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { generateKnockoutStage, GenerateError } from '@/lib/tournament/generate';

type Params = { params: Promise<{ id: string }> };

/** 组织者：小组赛全部结束后，按名次生成淘汰赛对阵 */
export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const ctx = await requireTournamentAdmin(id);
  if (!ctx) return fail('无权限', 403);

  try {
    const result = await generateKnockoutStage(id);
    return ok(result);
  } catch (e) {
    if (e instanceof GenerateError) return fail(e.message);
    throw e;
  }
}
