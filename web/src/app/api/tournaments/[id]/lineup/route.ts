import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { saveLineup, TeamLineupError, type TeamLineupPayload } from '@/lib/tournament/team';

type Params = { params: Promise<{ id: string }> };

/** 组织者：保存团体赛排兵布阵（生成五场比赛） */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const ctx = await requireTournamentAdmin(id);
  if (!ctx) return fail('无权限', 403);

  const body = await readJson(req) as Record<string, unknown>;
  const payload = body as unknown as TeamLineupPayload;
  if (!payload || typeof payload !== 'object' || !payload.sides || !payload.lineup) {
    return fail('排阵数据不完整');
  }
  const force = body.force === true;

  try {
    const result = await saveLineup(id, payload, force);
    return ok(result);
  } catch (e) {
    if (e instanceof TeamLineupError) return fail(e.message);
    throw e;
  }
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
