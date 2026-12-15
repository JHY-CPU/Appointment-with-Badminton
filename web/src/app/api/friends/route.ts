import type { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { unreadCountBySender } from '@/lib/social';
import { notify } from '@/lib/notify';

/** 好友申请被拒绝后，这么久内不能再次向同一个人申请 */
const REJECT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

interface RelationRow {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: string;
  respondedAt: Date | null;
}

/** 把一条关系置为已通过，并通知对方 */
async function acceptRelation(rel: RelationRow, me: { id: string; name: string }, otherId: string) {
  await db.friendship.update({
    where: { id: rel.id },
    data: { status: 'ACCEPTED', respondedAt: new Date() },
  });
  await notify({
    userId: otherId,
    type: 'FRIEND_ACCEPTED',
    title: '好友申请已通过',
    body: `${me.name} 通过了你的好友申请，现在可以私聊了`,
    link: `/chat/${me.id}`,
  });
  return ok({ autoAccepted: true });
}

async function sendRequestNotice(from: { id: string; name: string }, toId: string, requestMessage: string) {
  await notify({
    userId: toId,
    type: 'FRIEND_REQUEST',
    title: '收到好友申请',
    body: requestMessage ? `${from.name}：${requestMessage}` : `${from.name} 请求添加你为好友`,
    link: '/friends',
    dedupeKey: `friend-req-${from.id}-${toId}-${Date.now()}`,
  });
}

/**
 * 两人之间已有关系记录时的处理：
 * - 已是好友 → 拒绝；
 * - 待处理：对方先向我申请 → 直接通过；我已申请过 → 等待对方；
 * - 已拒绝：记录要留着——被拒绝的一方在冷静期内不能反复申请；
 *   而拒绝的一方现在主动来加，说明态度变了，直接成为好友。
 */
async function resolveExisting(
  rel: RelationRow,
  me: { id: string; name: string },
  otherId: string,
  requestMessage: string,
) {
  if (rel.status === 'ACCEPTED') return fail('你们已经是好友了');
  if (rel.status === 'PENDING') {
    if (rel.addresseeId === me.id) return acceptRelation(rel, me, otherId);
    return fail('好友申请已发送，等待对方处理');
  }

  if (rel.requesterId === me.id) {
    const cooldownUntil = (rel.respondedAt?.getTime() ?? 0) + REJECT_COOLDOWN_MS;
    if (Date.now() < cooldownUntil) {
      return fail('对方此前没有接受你的好友申请，过几天再试试吧');
    }
    // 冷静期已过：作为一次新的申请
    await db.friendship.update({
      where: { id: rel.id },
      data: { status: 'PENDING', requestMessage, respondedAt: null, createdAt: new Date() },
    });
    await sendRequestNotice(me, otherId, requestMessage);
    return ok({ sent: true }, 201);
  }

  // 我曾拒绝过对方，现在主动来加：直接成为好友
  return acceptRelation(rel, me, otherId);
}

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
  // 各好友的未读数一次取齐，不再逐个查询
  const unreadBySender = await unreadCountBySender(user.id);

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
        unread: unreadBySender.get(other.id) ?? 0,
      });
    } else if (r.status === 'PENDING') {
      // 已拒绝的记录不进任何列表，只用于冷静期判断
      if (r.addresseeId === user.id) {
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
  }

  friends.sort((a, b) => b.unread - a.unread || a.name.localeCompare(b.name, 'zh'));
  return ok({ friends, requestsIn, requestsOut });
}

/** 发送好友申请（可附言；对方已向我申请时自动互通过） */
async function __POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`freq:${user.id}`, 5, 60000)) {
    return fail('申请发送过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
  const targetUserId = String(body.targetUserId ?? '');
  const requestMessage = String(body.message ?? '').trim().slice(0, 100);
  if (!targetUserId || targetUserId === user.id) return fail('无效的好友目标');

  const target = await db.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, name: true },
  });
  if (!target) return fail('用户不存在', 404);

  const pairKey = [user.id, target.id].sort().join('+');
  const existing = await db.friendship.findUnique({ where: { pairKey } });
  if (existing) return resolveExisting(existing, user, target.id, requestMessage);

  try {
    await db.friendship.create({
      data: { requesterId: user.id, addresseeId: target.id, pairKey, status: 'PENDING', requestMessage },
    });
  } catch (e) {
    // 并发竞态：pairKey 唯一约束兜底（双方同时申请只会落一条记录）
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const rel = await db.friendship.findUnique({ where: { pairKey } });
      if (rel) return resolveExisting(rel, user, target.id, requestMessage);
    }
    throw e;
  }

  await sendRequestNotice(user, target.id, requestMessage);

  return ok({ sent: true }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
