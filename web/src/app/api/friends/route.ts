import type { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { unreadFrom } from '@/lib/social';
import { notify } from '@/lib/notify';

/** 好友列表 + 待处理申请（一次拉齐，好友页数据源） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const rels = await db.friendship.findMany({
    where: { OR: [{ requesterId: user.id }, { addresseeId: user.id }] },
    include: {
      requester: { select: { id: true, name: true, studentId: true } },
      addressee: { select: { id: true, name: true, studentId: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  const friends: { userId: string; name: string; studentId: string | null; unread: number }[] = [];
  const requestsIn: {
    id: string;
    userId: string;
    name: string;
    requestMessage: string;
    createdAt: string;
  }[] = [];
  const requestsOut: { id: string; userId: string; name: string; createdAt: string }[] = [];

  for (const r of rels) {
    const other = r.requesterId === user.id ? r.addressee : r.requester;
    if (r.status === 'ACCEPTED') {
      friends.push({
        userId: other.id,
        name: other.name,
        studentId: other.studentId,
        unread: await unreadFrom(user.id, other.id),
      });
    } else if (r.addresseeId === user.id) {
      requestsIn.push({
        id: r.id,
        userId: other.id,
        name: other.name,
        requestMessage: r.requestMessage,
        createdAt: r.createdAt.toISOString(),
      });
    } else {
      requestsOut.push({ id: r.id, userId: other.id, name: other.name, createdAt: r.createdAt.toISOString() });
    }
  }

  friends.sort((a, b) => b.unread - a.unread || a.name.localeCompare(b.name, 'zh'));
  return ok({ friends, requestsIn, requestsOut });
}

/** 发送好友申请（可附言；对方已向我申请时自动互通过） */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`freq:${user.id}`, 5, 60000)) {
    return fail('申请发送过于频繁，请稍后再试', 429);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const targetUserId = String(body.targetUserId ?? '');
  const requestMessage = String(body.message ?? '').trim().slice(0, 100);
  if (!targetUserId || targetUserId === user.id) return fail('无效的好友目标');

  const target = await db.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, name: true },
  });
  if (!target) return fail('用户不存在', 404);

  const existing = await db.friendship.findFirst({
    where: {
      pairKey: [user.id, target.id].sort().join('+'),
    },
  });
  if (existing?.status === 'ACCEPTED') return fail('你们已经是好友了');
  if (existing) {
    // 对方先向我申请 → 直接互通过；我已申请过 → 等待对方
    if (existing.addresseeId === user.id) {
      await db.friendship.update({
        where: { id: existing.id },
        data: { status: 'ACCEPTED', respondedAt: new Date() },
      });
      await notify({
        userId: target.id,
        type: 'FRIEND_ACCEPTED',
        title: '好友申请已通过',
        body: `${user.name} 通过了你的好友申请，现在可以私聊了`,
        link: `/chat/${user.id}`,
      });
      return ok({ autoAccepted: true });
    }
    return fail('好友申请已发送，等待对方处理');
  }

  const pairKey = [user.id, target.id].sort().join('+');
  try {
    await db.friendship.create({
      data: { requesterId: user.id, addresseeId: target.id, pairKey, status: 'PENDING', requestMessage },
    });
  } catch (e) {
    // 并发竞态：pairKey 唯一约束兜底（双方同时申请只会落一条记录）
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const rel = await db.friendship.findUnique({ where: { pairKey } });
      if (rel?.status === 'ACCEPTED') return fail('你们已经是好友了');
      if (rel && rel.addresseeId === user.id) {
        await db.friendship.update({
          where: { id: rel.id },
          data: { status: 'ACCEPTED', respondedAt: new Date() },
        });
        await notify({
          userId: target.id,
          type: 'FRIEND_ACCEPTED',
          title: '好友申请已通过',
          body: `${user.name} 通过了你的好友申请，现在可以私聊了`,
          link: `/chat/${user.id}`,
        });
        return ok({ autoAccepted: true });
      }
      return fail('好友申请已发送，等待对方处理');
    }
    throw e;
  }

  await notify({
    userId: target.id,
    type: 'FRIEND_REQUEST',
    title: '收到好友申请',
    body: requestMessage ? `${user.name}：${requestMessage}` : `${user.name} 请求添加你为好友`,
    link: '/friends',
    dedupeKey: `friend-req-${user.id}-${target.id}-${Date.now()}`,
  });

  return ok({ sent: true }, 201);
}
