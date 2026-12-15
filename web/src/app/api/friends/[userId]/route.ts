import type { NextRequest } from 'next/server';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';
import { removeDmImages } from '@/lib/dm-files';

type Params = { params: Promise<{ userId: string }> };

/** 删除好友 / 撤回我发出的申请（?deleteMessages=true 同时清除双方私聊记录） */
export async function DELETE(req: NextRequest, { params }: Params) {
  const { userId: other } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`friends:delete:${user.id}`, 30, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  // 只处理「已是好友」和「待处理」的关系：被拒绝的记录要留着做冷静期，不能借删除接口抹掉
  const deleted = await db.friendship.deleteMany({
    where: {
      status: { in: ['ACCEPTED', 'PENDING'] },
      OR: [
        { requesterId: user.id, addresseeId: other },
        { requesterId: other, addresseeId: user.id },
      ],
    },
  });
  if (deleted.count === 0) return fail('未找到相关好友关系', 404);

  const newUrl = new URL(req.url);
  const deleteMessages = newUrl.searchParams.get('deleteMessages') === 'true';
  if (deleteMessages) {
    const pair = {
      OR: [
        { senderId: user.id, receiverId: other },
        { senderId: other, receiverId: user.id },
      ],
    };
    // 图片消息的文件在媒体目录里，删记录的同时把文件也清掉
    const images = await db.directMessage.findMany({ where: { ...pair, type: 'image' }, select: { content: true } });
    await db.directMessage.deleteMany({ where: pair });
    await removeDmImages(images.map((m) => m.content));
  }

  return ok({ removed: deleted.count, messagesDeleted: deleteMessages });
}
