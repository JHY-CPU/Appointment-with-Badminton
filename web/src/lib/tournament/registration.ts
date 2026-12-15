// 报名撤销后的队伍收尾（用户撤销报名与组织者移除报名共用）
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';

type Db = Prisma.TransactionClient | typeof db;

/**
 * 有成员退出双打组合后的处理：
 * - 队伍已被比赛引用：原样保留，避免破坏赛程与成绩；
 * - 队伍已无有效成员，或双打只剩一个人（缺了搭档没法上场）：解散队伍，
 *   剩余成员回到「未配对」状态，由组织者重新配对，或由其自行撤销报名。
 */
export async function releaseTeamAfterWithdrawal(tx: Db, teamId: string): Promise<void> {
  const team = await tx.team.findUnique({ where: { id: teamId }, select: { player2Id: true } });
  if (!team) return;
  const members = await tx.registration.findMany({
    where: { teamId, status: { not: 'WITHDRAWN' } },
    select: { id: true },
  });
  // 双打组合两人都还在，或单人队伍的唯一成员还在：不用处理
  if (members.length >= 2 || (members.length === 1 && !team.player2Id)) return;
  const referenced = await tx.match.count({
    where: { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
  });
  if (referenced > 0) return;
  if (members.length > 0) {
    await tx.registration.updateMany({
      where: { id: { in: members.map((m) => m.id) } },
      data: { teamId: null },
    });
  }
  await tx.team.delete({ where: { id: teamId } });
}
