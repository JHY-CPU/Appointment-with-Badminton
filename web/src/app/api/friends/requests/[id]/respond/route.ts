import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { notify } from '@/lib/notify';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 处理好友申请（通过/拒绝；仅接收方） */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`friends:respond:${user.id}`, 30, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const rel = await db.friendship.findUnique({
    where: { id },
    include: { requester: { select: { id: true, name: true } } },
  });
  if (!rel) return fail('申请不存在', 404);
  if (rel.addresseeId !== user.id) return fail('只能处理发给自己的申请', 403);
  if (rel.status !== 'PENDING') return fail('该申请已处理');

  const body = await readJson(req) as Record<string, unknown>;
  const accept = body.accept === true;

  if (accept) {
    // 条件更新：重复点击 / 并发请求只有第一次生效，避免重复发通知
    const accepted = await db.friendship.updateMany({
      where: { id, status: 'PENDING', addresseeId: user.id },
      data: { status: 'ACCEPTED', respondedAt: new Date() },
    });
    if (accepted.count === 0) return fail('该申请已处理');
    await notify({
      userId: rel.requester.id,
      type: 'FRIEND_ACCEPTED',
      title: '好友申请已通过',
      body: `${user.name} 通过了你的好友申请，现在可以私聊了`,
      link: `/chat/${user.id}`,
    });
    return ok({ status: 'ACCEPTED' });
  }

  // 拒绝不删记录而是标记为 REJECTED：否则对方可以立刻再次申请、反复打扰；
  // 现在被拒绝的一方 7 天内不能再申请（见 api/friends/route.ts 的 resolveExisting）
  const rejected = await db.friendship.updateMany({
    where: { id, status: 'PENDING', addresseeId: user.id },
    data: { status: 'REJECTED', respondedAt: new Date() },
  });
  if (rejected.count === 0) return fail('该申请已处理');
  return ok({ status: 'REJECTED' });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
