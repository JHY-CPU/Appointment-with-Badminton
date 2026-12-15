import type { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { requireTournamentAdmin, isTournamentAdmin, type TournamentAdminContext } from '@/lib/access';
import { db } from '@/lib/db';
import { loadTournamentBundle } from '@/lib/tournament/dto';
import { isRulesId } from '@/lib/scoring/rules';

type Params = { params: Promise<{ id: string }> };

const TYPES = ['SINGLES', 'DOUBLES', 'MIXED'];
const FORMATS = ['ROUND_ROBIN', 'KNOCKOUT', 'GROUP_KNOCKOUT', 'TEAM'];
/** 重新开放报名时，原报名截止时间已过则顺延 3 天 */
const REOPEN_EXTEND_MS = 3 * 24 * 60 * 60 * 1000;

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  // 学号脱敏：只有组织者/管理员在接口里能看到学号，公开访问一律返回 null；
  // 报名名单同理，公开访问只返回已通过的报名和访问者自己的报名
  const user = await getCurrentUser();
  const t = await db.tournament.findUnique({ where: { id } });
  if (!t) return fail('赛事不存在', 404);
  const isOrganizer = isTournamentAdmin(t, user);
  const bundle = await loadTournamentBundle(id, {
    includeStudentIds: isOrganizer,
    viewerId: user?.id ?? null,
  });
  if (!bundle) return fail('赛事不存在', 404);
  return ok({ ...bundle, isOrganizer });
}

class EditError extends Error {}

function intField(value: unknown, label: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new EditError(`${label}需为 ${min}-${max} 的整数`);
  return n;
}

/** 日期字段：传 null 或空字符串表示清空 */
function dateField(value: unknown, label: string): Date | null {
  if (value === null || value === '') return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new EditError(`${label}格式不正确`);
  return d;
}

/** 编辑赛事信息：哪些字段能改取决于赛事进行到哪一步（与创建时的校验口径一致） */
async function editTournament(ctx: TournamentAdminContext, body: Record<string, unknown>) {
  const t = ctx.tournament;
  // 赛程生成后，场地数、报名截止、分组方案、计分规则已经和已有对阵绑定
  const beforeDraw = t.status === 'REGISTRATION' || t.status === 'GROUPING';
  const activeCount = await db.registration.count({
    where: { tournamentId: t.id, status: { not: 'WITHDRAWN' } },
  });

  const data: Prisma.TournamentUncheckedUpdateInput = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name || name.length > 50) throw new EditError('赛事名称需为 1-50 字');
    data.name = name;
  }
  if (body.description !== undefined) data.description = String(body.description).trim().slice(0, 500);
  if (body.venue !== undefined) data.venue = String(body.venue).trim().slice(0, 100);
  if (body.startDate !== undefined) data.startDate = dateField(body.startDate, '比赛时间');
  if (body.registrationDeadline !== undefined) {
    if (!beforeDraw) throw new EditError('赛程已生成，不能修改报名截止时间');
    data.registrationDeadline = dateField(body.registrationDeadline, '报名截止时间');
  }
  if (body.courtCount !== undefined) {
    if (!beforeDraw) throw new EditError('赛程已生成，不能修改场地数量');
    data.courtCount = intField(body.courtCount, '场地数', 1, 16);
  }
  if (body.maxPlayers !== undefined) {
    if (t.status !== 'REGISTRATION') throw new EditError('报名结束后不能修改人数上限');
    const maxPlayers = intField(body.maxPlayers, '人数上限', 4, 256);
    if (maxPlayers < activeCount) throw new EditError(`人数上限不能低于当前报名人数（${activeCount}）`);
    data.maxPlayers = maxPlayers;
  }
  if (body.groupCount !== undefined || body.advancePerGroup !== undefined) {
    const format = body.format !== undefined ? String(body.format) : t.format;
    if (!beforeDraw) throw new EditError('赛程已生成，不能修改分组方案');
    if (format !== 'GROUP_KNOCKOUT') throw new EditError('仅「小组赛 + 淘汰赛」赛制使用分组方案');
    if (body.groupCount !== undefined) data.groupCount = intField(body.groupCount, '分组数', 2, 8);
    if (body.advancePerGroup !== undefined) {
      data.advancePerGroup = intField(body.advancePerGroup, '每组出线数', 1, 4);
    }
  }
  if (body.rulesId !== undefined) {
    if (!beforeDraw) throw new EditError('赛程已生成，不能修改计分规则');
    if (!isRulesId(String(body.rulesId))) throw new EditError('计分规则不正确');
    data.rulesId = String(body.rulesId);
  }
  if (body.format !== undefined || body.type !== undefined) {
    // 类型与赛制决定报名和配对方式，只在还没有人报名时才能修改
    if (t.status !== 'REGISTRATION' || activeCount > 0) {
      throw new EditError('已有人报名或报名已截止，不能修改比赛类型与赛制');
    }
    const format = String(body.format ?? t.format);
    const type = String(body.type ?? t.type);
    if (!FORMATS.includes(format)) throw new EditError('赛制不正确');
    if (!TYPES.includes(type)) throw new EditError('比赛类型不正确');
    data.format = format;
    // 团体赛按选手报名，由组织者排兵布阵，不分单双打类型
    data.type = format === 'TEAM' ? 'SINGLES' : type;
  }
  if (Object.keys(data).length === 0) throw new EditError('没有需要修改的内容');

  await db.tournament.update({ where: { id: t.id }, data });
  return ok(await loadTournamentBundle(t.id, { includeStudentIds: true }));
}

async function __PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await requireTournamentAdmin(id);
  if (!ctx) return fail('无权限或赛事不存在', 403);

  const body = await readJson(req) as Record<string, unknown>;
  const action = String(body.action ?? '');
  const t = ctx.tournament;

  if (action === 'edit') {
    try {
      return await editTournament(ctx, body);
    } catch (e) {
      if (e instanceof EditError) return fail(e.message);
      throw e;
    }
  }

  const transitions: Record<string, { from: string[]; to: string }> = {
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

  // 重新开放报名时原截止时间已过：报名接口按截止时间硬校验，不顺延的话这次操作不会生效
  const extendDeadline =
    action === 'reopen' && !!t.registrationDeadline && t.registrationDeadline.getTime() <= Date.now();
  const registrationDeadline = extendDeadline ? new Date(Date.now() + REOPEN_EXTEND_MS) : undefined;
  const pad = (n: number) => String(n).padStart(2, '0');

  await db.tournament.update({
    where: { id },
    data: { status: rule.to, ...(registrationDeadline ? { registrationDeadline } : {}) },
  });
  return ok({
    status: rule.to,
    ...(registrationDeadline
      ? {
          notice: `原报名截止时间已过，已顺延至 ${registrationDeadline.getFullYear()}-${pad(registrationDeadline.getMonth() + 1)}-${pad(registrationDeadline.getDate())} ${pad(registrationDeadline.getHours())}:${pad(registrationDeadline.getMinutes())}，可在「编辑赛事」中调整`,
        }
      : {}),
  });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
