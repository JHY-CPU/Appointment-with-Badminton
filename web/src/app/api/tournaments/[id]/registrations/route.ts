import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { notifyRegistrationReview } from '@/lib/notify';
import { releaseTeamAfterWithdrawal } from '@/lib/tournament/registration';

type Params = { params: Promise<{ id: string }> };

/** 组织者：审核报名 / 设置水平分 / 移除报名 */
async function __PATCH(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);

  const body = await readJson(req) as Record<string, unknown>;
  const action = String(body.action ?? '');
  const registrationId = String(body.registrationId ?? '');
  const reg = await db.registration.findUnique({ where: { id: registrationId } });
  if (!reg || reg.tournamentId !== tournamentId) return fail('报名记录不存在', 404);

  switch (action) {
    case 'approve': {
      await db.registration.update({ where: { id: reg.id }, data: { status: 'APPROVED' } });
      const tournament = await db.tournament.findUnique({
        where: { id: tournamentId },
        select: { name: true },
      });
      await notifyRegistrationReview({
        userId: reg.userId,
        tournamentId,
        tournamentName: tournament?.name ?? '',
        approved: true,
      });
      return ok({ status: 'APPROVED' });
    }
    case 'remove': {
      // 赛程生成后再移除报名会破坏已排赛程 / 已完赛成绩，只允许报名与分组阶段操作
      if (!['REGISTRATION', 'GROUPING'].includes(ctx.tournament.status)) {
        return fail('赛程已生成，不能移除报名');
      }
      await db.$transaction(async (tx) => {
        await tx.registration.update({
          where: { id: reg.id },
          data: { status: 'WITHDRAWN', teamId: null },
        });
        // 队伍已被比赛引用则保留（避免破坏赛程与成绩）；双打只剩一人则解散，剩余成员回到未配对
        if (reg.teamId) await releaseTeamAfterWithdrawal(tx, reg.teamId);
      });
      const tournament = await db.tournament.findUnique({
        where: { id: tournamentId },
        select: { name: true },
      });
      await notifyRegistrationReview({
        userId: reg.userId,
        tournamentId,
        tournamentName: tournament?.name ?? '',
        approved: false,
      });
      return ok({ status: 'WITHDRAWN' });
    }
    case 'unpair': {
      // 拆对：解除一组双打配对，双方回到未配对状态（赛程生成后不能调整）
      if (!reg.teamId) return fail('该选手尚未配对');
      const teamId = reg.teamId;
      if (!['REGISTRATION', 'GROUPING'].includes(ctx.tournament.status)) {
        return fail('赛程已生成，不能调整配对');
      }
      const referenced = await db.match.count({
        where: { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
      });
      if (referenced > 0) return fail('该组合已进入赛程，不能拆对');
      await db.$transaction(async (tx) => {
        await tx.registration.updateMany({ where: { teamId }, data: { teamId: null } });
        await tx.team.delete({ where: { id: teamId } });
      });
      return ok({ unpaired: true });
    }
    case 'setSeed': {
      const seedScore = Number(body.seedScore ?? 0);
      if (!Number.isInteger(seedScore) || seedScore < 0 || seedScore > 3000) {
        return fail('水平分需为 0-3000 的整数');
      }
      await db.registration.update({ where: { id: reg.id }, data: { seedScore } });
      return ok({ seedScore });
    }
    case 'setSide': {
      // TEAM 团体赛代表队分配：0 = A 队，1 = B 队，null = 未分配
      const sideRaw = body.side;
      const side =
        sideRaw === 0 || sideRaw === 1 ? (sideRaw as number) : sideRaw === null ? null : undefined;
      if (side === undefined) return fail('side 需为 0、1 或 null');
      await db.registration.update({ where: { id: reg.id }, data: { side } });
      return ok({ side });
    }
    default:
      return fail('未知操作');
  }
}

/** 组织者：手动配对双打组合 */
async function __POST(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);
  if (ctx.tournament.type === 'SINGLES') return fail('单打赛事无需配对');

  const body = await readJson(req) as Record<string, unknown>;
  const regA = await db.registration.findUnique({
    where: { id: String(body.regAId ?? '') },
    include: { user: { select: { name: true, gender: true } } },
  });
  const regB = await db.registration.findUnique({
    where: { id: String(body.regBId ?? '') },
    include: { user: { select: { name: true, gender: true } } },
  });
  if (!regA || !regB || regA.tournamentId !== tournamentId || regB.tournamentId !== tournamentId) {
    return fail('报名记录不存在', 404);
  }
  if (regA.id === regB.id) return fail('不能与自己配对');
  // 混双必须一男一女（性别未知时放行，与团体赛排阵的口径一致）
  if (
    ctx.tournament.type === 'MIXED' &&
    regA.user.gender !== 'UNKNOWN' &&
    regA.user.gender === regB.user.gender
  ) {
    return fail('混双需要一男一女，不能把两名同性别的选手配对');
  }
  if (regA.status === 'WITHDRAWN' || regB.status === 'WITHDRAWN') return fail('存在已撤销的报名');
  if (regA.teamId || regB.teamId) return fail('存在已配对的选手，请先撤销其组队');

  const team = await db.team.create({
    data: {
      tournamentId,
      name: `${regA.user.name}/${regB.user.name}`,
      player1Id: regA.userId,
      player2Id: regB.userId,
    },
  });
  await db.registration.updateMany({
    where: { id: { in: [regA.id, regB.id] } },
    data: { teamId: team.id },
  });

  return ok({ teamId: team.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
export const POST = withBodyLimit(__POST);
