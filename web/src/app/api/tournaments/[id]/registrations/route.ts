import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { requireTournamentAdmin } from '@/lib/access';
import { notifyRegistrationReview } from '@/lib/notify';

type Params = { params: Promise<{ id: string }> };

/** 组织者：审核报名 / 设置水平分 / 移除报名 */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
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
      await db.registration.update({
        where: { id: reg.id },
        data: { status: 'WITHDRAWN', teamId: null },
      });
      if (reg.teamId) {
        const activeMembers = await db.registration.count({
          where: { teamId: reg.teamId, status: { not: 'WITHDRAWN' } },
        });
        // 无其他有效成员时才尝试删队；队伍若已被比赛引用（homeTeamId/awayTeamId）则保留，
        // 避免破坏已生成的赛程与完赛成绩（队伍仅逻辑退役，不再有有效报名）
        if (activeMembers === 0) {
          const referenced = await db.match.count({
            where: { OR: [{ homeTeamId: reg.teamId }, { awayTeamId: reg.teamId }] },
          });
          if (referenced === 0) await db.team.delete({ where: { id: reg.teamId } });
        }
      }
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
export async function POST(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const ctx = await requireTournamentAdmin(tournamentId);
  if (!ctx) return fail('无权限', 403);
  if (ctx.tournament.type === 'SINGLES') return fail('单打赛事无需配对');

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const regA = await db.registration.findUnique({
    where: { id: String(body.regAId ?? '') },
    include: { user: { select: { name: true } } },
  });
  const regB = await db.registration.findUnique({
    where: { id: String(body.regBId ?? '') },
    include: { user: { select: { name: true } } },
  });
  if (!regA || !regB || regA.tournamentId !== tournamentId || regB.tournamentId !== tournamentId) {
    return fail('报名记录不存在', 404);
  }
  if (regA.id === regB.id) return fail('不能与自己配对');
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
