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

  const meetup = await db.meetup.findUnique({ where: { id } });
  if (!meetup) return fail('约球不存在', 404);

  const end = new Date(`${meetup.date}T${String(meetup.endHour).padStart(2, '0')}:00:00`).getTime();
  if (Number.isNaN(end) || end <= Date.now()) return fail('该约球已结束');

  let outcome: { joined: number; full: boolean } | { error: string; status: 400 | 409 };
  try {
    outcome = await db.$transaction(async (tx) => {
      // 先做一次不改变数据的写入，拿到 SQLite 的写锁：后面的「查重 → 数人数 → 写参加记录」
      // 才是原子的。以前是在事务外数人数再写入，最后几个名额会被同时点击的请求挤爆。
      await tx.meetup.update({ where: { id }, data: { capacity: meetup.capacity } });
      const existing = await tx.meetupParticipant.findUnique({
        where: { meetupId_userId: { meetupId: id, userId: user.id } },
      });
      if (existing) return { error: '你已经加入了这个约球', status: 400 } as const;
      const joined = await tx.meetupParticipant.count({ where: { meetupId: id } });
      if (joined >= meetup.capacity) return { error: '人数已满', status: 409 } as const;
      await tx.meetupParticipant.create({ data: { meetupId: id, userId: user.id } });
      return { joined, full: joined + 1 >= meetup.capacity } as const;
    });
  } catch (e) {
    // 并发写入时 SQLite 可能报 database is locked：提示重试，而不是 500
    if (String(e).includes('locked')) return fail('当前操作的人太多，请重试', 409);
    throw e;
  }
  if ('error' in outcome) return fail(outcome.error, outcome.status);

  if (user.id !== meetup.hostId) {
    await notifyMeetupJoined({
      hostId: meetup.hostId,
      userName: user.name,
      meetupId: meetup.id,
      date: meetup.date,
      startHour: meetup.startHour,
    });
  }

  return ok({ joined: outcome.joined + 1, capacity: meetup.capacity, full: outcome.full }, 201);
}
