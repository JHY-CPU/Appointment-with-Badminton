import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { isRulesId, DEFAULT_RULES_ID } from '@/lib/scoring/rules';
import { rateLimit } from '@/lib/ratelimit';

const TYPES = ['SINGLES', 'DOUBLES', 'MIXED'];
const FORMATS = ['ROUND_ROBIN', 'KNOCKOUT', 'GROUP_KNOCKOUT', 'TEAM'];

export async function GET() {
  const user = await getCurrentUser();
  const tournaments = await db.tournament.findMany({
    include: { organizer: { select: { name: true } }, _count: { select: { registrations: true } } },
    orderBy: { createdAt: 'desc' },
  });
  // 当前用户已通过报名（或自己组织）的赛事：上传分析视频只能关联自己参加的赛事，前端据此过滤下拉列表
  const joinedIds = new Set(
    user
      ? (
          await db.registration.findMany({
            where: { userId: user.id, status: 'APPROVED' },
            select: { tournamentId: true },
          })
        ).map((r) => r.tournamentId)
      : [],
  );
  return ok(
    tournaments.map((t) => ({
      joined: t.organizerId === user?.id || joinedIds.has(t.id),
      id: t.id,
      name: t.name,
      description: t.description,
      type: t.type,
      format: t.format,
      rulesId: t.rulesId,
      status: t.status,
      venue: t.venue,
      courtCount: t.courtCount,
      startDate: t.startDate?.toISOString() ?? null,
      registrationDeadline: t.registrationDeadline?.toISOString() ?? null,
      organizerName: t.organizer.name,
      registrationCount: t._count.registrations,
      maxPlayers: t.maxPlayers,
      createdAt: t.createdAt.toISOString(),
    })),
  );
}

async function __POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 建赛为重操作：每用户每小时最多 5 场，防脚本批量建赛
  if (!rateLimit(`tournament:create:${user.id}`, 5, 60 * 60 * 1000)) {
    return fail('创建赛事过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  const type = String(body.type ?? '');
  const format = String(body.format ?? '');
  const rulesId = isRulesId(String(body.rulesId)) ? String(body.rulesId) : DEFAULT_RULES_ID;
  const description = String(body.description ?? '').trim().slice(0, 500);
  const venue = String(body.venue ?? '').trim().slice(0, 100);
  const courtCount = Number(body.courtCount ?? 1);
  const maxPlayers = Number(body.maxPlayers ?? 64);
  const groupCount = Number(body.groupCount ?? 4);
  const advancePerGroup = Number(body.advancePerGroup ?? 2);
  const startDate = body.startDate ? new Date(String(body.startDate)) : null;
  const registrationDeadline = body.registrationDeadline
    ? new Date(String(body.registrationDeadline))
    : null;

  if (!name || name.length > 50) return fail('请填写赛事名称（50 字以内）');
  if (!TYPES.includes(type)) return fail('请选择比赛类型');
  if (!FORMATS.includes(format)) return fail('请选择赛制');
  if (!Number.isInteger(courtCount) || courtCount < 1 || courtCount > 16) return fail('场地数需为 1-16');
  if (!Number.isInteger(maxPlayers) || maxPlayers < 4 || maxPlayers > 256) return fail('人数上限需为 4-256');
  if (!Number.isInteger(groupCount) || groupCount < 2 || groupCount > 8) return fail('分组数需为 2-8');
  if (!Number.isInteger(advancePerGroup) || advancePerGroup < 1 || advancePerGroup > 4) return fail('每组出线数需为 1-4');
  if (startDate && Number.isNaN(startDate.getTime())) return fail('比赛日期格式不正确');
  if (registrationDeadline && Number.isNaN(registrationDeadline.getTime())) return fail('报名截止时间格式不正确');

  const tournament = await db.tournament.create({
    data: {
      name,
      description,
      type,
      format,
      rulesId,
      venue,
      courtCount,
      maxPlayers,
      groupCount,
      advancePerGroup,
      startDate,
      registrationDeadline,
      organizerId: user.id,
    },
  });

  return ok({ id: tournament.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
