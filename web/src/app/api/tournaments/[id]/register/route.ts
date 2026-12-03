import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';

type Params = { params: Promise<{ id: string }> };

/** 用户报名（双打可携带队友学号自动配对） */
export async function POST(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const t = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!t) return fail('赛事不存在', 404);
  if (t.status !== 'REGISTRATION') return fail('报名未开放或已截止');
  if (t.registrationDeadline && new Date() > t.registrationDeadline) return fail('报名已截止');

  const existing = await db.registration.findUnique({
    where: { tournamentId_userId: { tournamentId, userId: user.id } },
  });
  if (existing && existing.status !== 'WITHDRAWN') return fail('你已报名该赛事');

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const partnerStudentId = String(body.partnerStudentId ?? '').trim() || null;

  const activeCount = await db.registration.count({
    where: { tournamentId, status: { not: 'WITHDRAWN' } },
  });
  if (activeCount >= t.maxPlayers) return fail('报名人数已满');

  // 双打：若队友已报名且互填了对方学号，自动配对组队
  let teamId: string | null = null;
  if (t.type !== 'SINGLES' && partnerStudentId && user.studentId) {
    const partnerUser = await db.user.findUnique({ where: { studentId: partnerStudentId } });
    if (partnerUser && partnerUser.id !== user.id) {
      const partnerReg = await db.registration.findUnique({
        where: { tournamentId_userId: { tournamentId, userId: partnerUser.id } },
      });
      if (
        partnerReg &&
        partnerReg.status !== 'WITHDRAWN' &&
        !partnerReg.teamId &&
        partnerReg.partnerStudentId === user.studentId
      ) {
        const team = await db.team.create({
          data: {
            tournamentId,
            name: `${partnerUser.name}/${user.name}`,
            player1Id: partnerUser.id,
            player2Id: user.id,
          },
        });
        await db.registration.update({
          where: { id: partnerReg.id },
          data: { teamId: team.id },
        });
        teamId = team.id;
      }
    }
  }

  const reg = await db.registration.create({
    data: {
      tournamentId,
      userId: user.id,
      partnerStudentId,
      teamId,
      status: 'PENDING',
    },
  });

  return ok({ id: reg.id, teamId }, 201);
}

/** 用户撤销报名 */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const reg = await db.registration.findUnique({
    where: { tournamentId_userId: { tournamentId, userId: user.id } },
  });
  if (!reg || reg.status === 'WITHDRAWN') return fail('未找到有效报名');

  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { status: true },
  });
  if (!t) return fail('赛事不存在', 404);
  // 赛程生成后退出报名会破坏已排赛程 / 已完赛成绩
  if (!['REGISTRATION', 'GROUPING'].includes(t.status)) {
    return fail('赛程已生成，不能移除报名');
  }

  await db.registration.update({
    where: { id: reg.id },
    data: { status: 'WITHDRAWN', teamId: null },
  });

  // 队伍若再无有效成员则删除；已被比赛引用的队伍保留，避免破坏赛程与成绩
  if (reg.teamId) {
    const activeMembers = await db.registration.count({
      where: { teamId: reg.teamId, status: { not: 'WITHDRAWN' } },
    });
    if (activeMembers === 0) {
      const referenced = await db.match.count({
        where: { OR: [{ homeTeamId: reg.teamId }, { awayTeamId: reg.teamId }] },
      });
      if (referenced === 0) await db.team.delete({ where: { id: reg.teamId } });
    }
  }

  return ok({ withdrawn: true });
}
