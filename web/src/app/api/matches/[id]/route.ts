import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import {
  applyPoint,
  undoPoint,
  resetMatch,
  setWalkover,
  setCourt,
  MatchOpError,
} from '@/lib/tournament/matchOps';
import { toMatchDTO, matchInclude } from '@/lib/tournament/dto';
import type { Side } from '@/lib/scoring/engine';

type Params = { params: Promise<{ id: string }> };

async function __PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const match = await db.match.findUnique({ where: { id }, select: { tournamentId: true } });
  if (!match) return fail('比赛不存在', 404);
  const ctx = await requireTournamentAdmin(match.tournamentId);
  if (!ctx) return fail('无权限', 403);

  const body = await readJson(req) as Record<string, unknown>;
  const op = String(body.op ?? '');
  const side = body.side === 'home' || body.side === 'away' ? (body.side as Side) : null;

  try {
    switch (op) {
      case 'point':
        if (!side) return fail('缺少得分方');
        await applyPoint(id, side);
        break;
      case 'undo':
        await undoPoint(id);
        break;
      case 'reset':
        await resetMatch(id);
        break;
      case 'walkover':
        if (!side) return fail('缺少判负胜方');
        await setWalkover(id, side);
        break;
      case 'court':
        await setCourt(id, Number(body.courtNo ?? 0));
        break;
      default:
        return fail('未知操作');
    }
  } catch (e) {
    if (e instanceof MatchOpError) return fail(e.message);
    throw e;
  }

  const updated = await db.match.findUnique({ where: { id }, include: matchInclude });
  return ok({ match: updated ? toMatchDTO(updated, ctx.tournament.rulesId) : null });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
