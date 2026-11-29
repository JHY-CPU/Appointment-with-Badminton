import type { NextRequest } from 'next/server';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

type Params = { params: Promise<{ userId: string }> };

/** 删除好友 / 撤回我发出的申请（?deleteMessages=true 同时清除双方私聊记录） */
export async function DELETE(req: NextRequest, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const deleted = await db.friendship.deleteMany({
    where: {
      OR: [
        { requesterId: user.id, addresseeId: other },
        { requesterId: other, addresseeId: user.id },
      ],
    },
  });
  if (deleted.count === 0) return fail('未找到相关好友关系', 404);

  const newUrl = new URL(req.url);
  if (newUrl.searchParams.get('deleteMessages') === 'true') {
    await db.directMessage.deleteMany({
      where: {
        OR: [
          { senderId: user.id, receiverId: other },
          { senderId: other, receiverId: user.id },
        ],
      },
    });
  }

  return ok({ removed: deleted.count, messagesDeleted: newUrl.searchParams.get('deleteMessages') === 'true' });
}
