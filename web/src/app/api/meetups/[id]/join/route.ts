import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { notifyMeetupJoined } from '@/lib/notify';
import { rateLimit } from '@/lib/ratelimit';


type Params = { params: Promise<{ id: string }> };

/** 一键加入约球（满员自动锁定） */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多加入 10 场，防脚本批量占位
  if (!rateLimit(`meetup:join:${user.id}`, 10, 60 * 1000)) {
    return fail('加入约球过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const meetup = await db.meetup.findUnique({
    where: { id },
    include: { _count: { select: { participants: true } } },
  });
  if (!meetup) return fail('约球不存在', 404);

  const end = new Date(`${meetup.date}T${String(meetup.endHour).padStart(2, '0')}:00:00`).getTime();
  if (Number.isNaN(end) || end <= Date.now()) return fail('该约球已结束');

  const existing = await db.meetupParticipant.findUnique({
    where: { meetupId_userId: { meetupId: id, userId: user.id } },
  });
  if (existing) return fail('你已经加入了这个约球');

  const joined = meetup._count.participants;
  if (joined >= meetup.capacity) return fail('人数已满');

  const full = joined + 1 >= meetup.capacity;
  await db.meetupParticipant.create({ data: { meetupId: id, userId: user.id } });

  if (user.id !== meetup.hostId) {
    await notifyMeetupJoined({
      hostId: meetup.hostId,
      userName: user.name,
      meetupId: meetup.id,
      date: meetup.date,
      startHour: meetup.startHour,
    });
  }

  return ok({ joined: joined + 1, capacity: meetup.capacity, full }, 201);
}
