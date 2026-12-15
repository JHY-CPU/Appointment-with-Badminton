import type { NextRequest } from 'next/server';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isFriend } from '@/lib/social';
import { rateLimit } from '@/lib/ratelimit';
import { publishDm } from '@/lib/chat-events';
import { notify } from '@/lib/notify';

type Params = { params: Promise<{ userId: string }> };

/** 会话消息（读取即标记已读） */
export async function GET(req: NextRequest, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!(await isFriend(user.id, other))) return fail('仅好友之间可以私聊', 403);

  const friend = await db.user.findUnique({
    where: { id: other },
    select: { id: true, name: true },
  });
  if (!friend) return fail('好友不存在', 404);

  // 标记对方发来的消息为已读
  await db.directMessage.updateMany({
    where: { senderId: other, receiverId: user.id, readAt: null },
    data: { readAt: new Date() },
  });

  // ?before=<ISO 时间>：加载更早的消息（分页）
  const before = new URL(req.url).searchParams.get('before');
  const beforeDate = before ? new Date(before) : null;
  const rows = await db.directMessage.findMany({
    where: {
      OR: [
        { senderId: user.id, receiverId: other },
        { senderId: other, receiverId: user.id },
      ],
      ...(beforeDate && !Number.isNaN(beforeDate.getTime())
        ? { createdAt: { lt: beforeDate } }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const hasMore = rows.length === 100;

  // 约球卡片附带的约球信息
  const meetupIds = [...new Set(rows.filter((r) => r.meetupId).map((r) => r.meetupId as string))];
  const meetups = meetupIds.length
    ? await db.meetup.findMany({
        where: { id: { in: meetupIds } },
        include: {
          venue: { select: { name: true } },
          _count: { select: { participants: true } },
        },
      })
    : [];
  const meetupById = new Map(
    meetups.map((m) => [
      m.id,
      {
        id: m.id,
        date: m.date,
        startHour: m.startHour,
        endHour: m.endHour,
        venueName: m.venue?.name ?? null,
        courtNo: m.courtNo,
        skillLevel: m.skillLevel,
        joined: m._count.participants,
        capacity: m.capacity,
      },
    ]),
  );

  return ok({
    friend: { userId: friend.id, name: friend.name },
    hasMore,
    messages: rows
      .reverse()
      .map((r) => ({
        id: r.id,
        mine: r.senderId === user.id,
        type: r.type,
        content: r.content,
        meetup: r.meetupId ? (meetupById.get(r.meetupId) ?? null) : null,
        read: Boolean(r.readAt),
        createdAt: r.createdAt.toISOString(),
      })),
  });
}

/** 发送文本消息 */
async function __POST(req: NextRequest, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (other === user.id) return fail('不能给自己发消息');
  if (!(await isFriend(user.id, other))) return fail('仅好友之间可以私聊', 403);
  if (!rateLimit(`dm:${user.id}`, 30, 60000)) {
    return fail('发送过于频繁，请稍后再试', 429);
  }

  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;
  const content = String(body.content ?? '').trim();
  if (!content || content.length > 1000) return fail('消息需为 1-1000 字');

  const msg = await db.directMessage.create({
    data: { senderId: user.id, receiverId: other, content },
  });

  const dto = {
    id: msg.id,
    type: 'text' as const,
    content: msg.content,
    meetupId: null,
    createdAt: msg.createdAt.toISOString(),
  };
  // SSE 实时推送（同实例秒达；跨实例由订阅方兜底轮询）
  publishDm({ senderId: user.id, receiverId: other, message: dto });

  await notify({
    userId: other,
    type: 'DM_NEW',
    title: '收到新私信',
    body: `${user.name}：${content.slice(0, 40)}`,
    link: `/chat/${user.id}`,
    dedupeKey: `dm-${msg.id}`,
  });

  return ok({ id: msg.id, image: null }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
