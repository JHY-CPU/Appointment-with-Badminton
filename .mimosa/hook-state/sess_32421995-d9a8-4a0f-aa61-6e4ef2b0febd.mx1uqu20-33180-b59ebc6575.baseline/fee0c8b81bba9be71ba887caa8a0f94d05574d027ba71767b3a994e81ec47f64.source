import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { notify } from '@/lib/notify';

type Params = { params: Promise<{ id: string }> };

/** 处理好友申请（通过/拒绝；仅接收方） */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const rel = await db.friendship.findUnique({
    where: { id },
    include: { requester: { select: { id: true, name: true } } },
  });
  if (!rel) return fail('申请不存在', 404);
  if (rel.addresseeId !== user.id) return fail('只能处理发给自己的申请', 403);
  if (rel.status !== 'PENDING') return fail('该申请已处理');

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const accept = body.accept === true;

  if (accept) {
    await db.friendship.update({
      where: { id },
      data: { status: 'ACCEPTED', respondedAt: new Date() },
    });
    await notify({
      userId: rel.requester.id,
      type: 'FRIEND_ACCEPTED',
      title: '好友申请已通过',
      body: `${user.name} 通过了你的好友申请，现在可以私聊了`,
      link: `/chat/${user.id}`,
    });
    return ok({ status: 'ACCEPTED' });
  }

  await db.friendship.delete({ where: { id } });
  return ok({ status: 'REJECTED' });
}
