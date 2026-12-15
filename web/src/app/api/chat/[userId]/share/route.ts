import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isFriend } from '@/lib/social';
import { publishDm } from '@/lib/chat-events';
import { rateLimit } from '@/lib/ratelimit';
import { notify } from '@/lib/notify';

type Params = { params: Promise<{ userId: string }> };

/** 把我的约球以卡片形式分享到聊天（实时推送 + 通知） */
async function __POST(req: Request, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (other === user.id) return fail('不能给自己发消息');
  if (!(await isFriend(user.id, other))) return fail('仅好友之间可以私聊', 403);
  if (!rateLimit(`dm-share:${user.id}`, 10, 60 * 1000)) {
    return fail('分享过于频繁，请稍后再试', 429);
  }

  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;
  const meetupId = String(body.meetupId ?? '');
  const meetup = await db.meetup.findUnique({
    where: { id: meetupId },
    include: { participants: true },
  });
  if (!meetup) return fail('约球不存在', 404);
  const end = new Date(`${meetup.date}T${String(meetup.endHour).padStart(2, '0')}:00:00`).getTime();
  if (Number.isNaN(end) || end <= Date.now()) return fail('该约球已结束，无法分享');
  if (meetup.hostId !== user.id && !meetup.participants.some((p) => p.userId === user.id)) {
    return fail('只能分享自己发起或参与的约球');
  }

  const msg = await db.directMessage.create({
    data: {
      senderId: user.id,
      receiverId: other,
      type: 'meetup',
      meetupId: meetup.id,
      content: '🏸 一起来打球吧！',
    },
  });

  const dto = {
    id: msg.id,
    type: 'meetup' as const,
    content: msg.content,
    meetupId: meetup.id,
    createdAt: msg.createdAt.toISOString(),
  };
  publishDm({ senderId: user.id, receiverId: other, message: dto });

  await notify({
    userId: other,
    type: 'DM_NEW',
    title: '收到约球邀请',
    body: `${user.name} 邀请你参加 ${meetup.date} 的约球`,
    link: `/meetups/${meetup.id}`,
    dedupeKey: `dm-${msg.id}`,
  });

  return ok({ id: msg.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
