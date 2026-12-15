import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 退出约球（发起人请直接删除约球） */
export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`meetup:leave:${user.id}`, 30, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const meetup = await db.meetup.findUnique({ where: { id } });
  if (!meetup) return fail('约球不存在', 404);
  if (meetup.hostId === user.id) return fail('发起人不能退出，请直接删除该约球');

  const existing = await db.meetupParticipant.findUnique({
    where: { meetupId_userId: { meetupId: id, userId: user.id } },
  });
  if (!existing) return fail('你还没有加入这个约球');

  await db.meetupParticipant.delete({ where: { id: existing.id } });
  return ok({ left: true });
}
