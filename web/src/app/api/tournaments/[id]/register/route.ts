import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { releaseTeamAfterWithdrawal } from '@/lib/tournament/registration';

type Params = { params: Promise<{ id: string }> };

const pad = (n: number) => String(n).padStart(2, '0');

/** 报名截止时间展示：YYYY-MM-DD HH:mm（服务器本地时区） */
function formatDeadline(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type RegisterResult = { error: string; status: number } | { id: string; teamId: string | null };

/** 用户报名（双打可携带队友学号自动配对）；截止时间与人数上限在事务内硬校验 */
async function __POST(req: NextRequest, { params }: Params) {
  const { id: tournamentId } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 10 次报名请求，防脚本刷报名
  if (!rateLimit(`tournament:register:${user.id}`, 10, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const payload = await readJson(req) as Record<string, unknown>;
  const partnerStudentId = String(payload.partnerStudentId ?? '').trim() || null;

  // 校验（截止/上限/重复报名）与创建放在同一事务：count 与 create 原子执行，避免并发超员
  const result = await db.$transaction(async (tx): Promise<RegisterResult> => {
    const t = await tx.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) return { error: '赛事不存在', status: 404 };
    if (t.status !== 'REGISTRATION') return { error: '报名未开放或已截止', status: 400 };
    // 报名截止硬校验：registrationDeadline 真正生效
    if (t.registrationDeadline && new Date() > t.registrationDeadline) {
      return { error: `报名已于 ${formatDeadline(t.registrationDeadline)} 截止`, status: 400 };
    }

    const existing = await tx.registration.findUnique({
      where: { tournamentId_userId: { tournamentId, userId: user.id } },
    });
    if (existing && existing.status !== 'WITHDRAWN') return { error: '你已报名该赛事', status: 400 };

    // 人数上限硬校验：有效报名数（非 WITHDRAWN）达到 maxPlayers 即拒绝
    const activeCount = await tx.registration.count({
      where: { tournamentId, status: { not: 'WITHDRAWN' } },
    });
    if (activeCount >= t.maxPlayers) {
      return { error: `报名人数已满（上限 ${t.maxPlayers} 人）`, status: 400 };
    }

    // 双打：若队友已报名且互填了对方学号，自动配对组队
    let teamId: string | null = null;
    if (t.type !== 'SINGLES' && partnerStudentId && user.studentId) {
      const partnerUser = await tx.user.findUnique({ where: { studentId: partnerStudentId } });
      if (partnerUser && partnerUser.id !== user.id) {
        const partnerReg = await tx.registration.findUnique({
          where: { tournamentId_userId: { tournamentId, userId: partnerUser.id } },
        });
        // 混双必须一男一女：双方性别都已知且相同时不自动配对（仍可报名，由组织者另行安排）
        const sameKnownGender = user.gender !== 'UNKNOWN' && user.gender === partnerUser.gender;
        if (
          partnerReg &&
          partnerReg.status !== 'WITHDRAWN' &&
          !partnerReg.teamId &&
          partnerReg.partnerStudentId === user.studentId &&
          !(t.type === 'MIXED' && sameKnownGender)
        ) {
          const team = await tx.team.create({
            data: {
              tournamentId,
              name: `${partnerUser.name}/${user.name}`,
              player1Id: partnerUser.id,
              player2Id: user.id,
            },
          });
          await tx.registration.update({
            where: { id: partnerReg.id },
            data: { teamId: team.id },
          });
          teamId = team.id;
        }
      }
    }

    const reg = await tx.registration.create({
      data: {
        tournamentId,
        userId: user.id,
        partnerStudentId,
        teamId,
        status: 'PENDING',
      },
    });

    return { id: reg.id, teamId };
  });

  if ('error' in result) return fail(result.error, result.status);
  return ok({ id: result.id, teamId: result.teamId }, 201);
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

  await db.$transaction(async (tx) => {
    await tx.registration.update({
      where: { id: reg.id },
      data: { status: 'WITHDRAWN', teamId: null },
    });
    // 队伍已被比赛引用则保留（避免破坏赛程与成绩）；双打只剩一人则解散，剩余成员回到未配对
    if (reg.teamId) await releaseTeamAfterWithdrawal(tx, reg.teamId);
  });

  return ok({ withdrawn: true });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
