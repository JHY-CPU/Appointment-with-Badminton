// 社交模块：好友关系与私聊的公共查询
import { db } from '@/lib/db';

/** 两人是否互为好友（ACCEPTED 双向语义） */
export async function isFriend(a: string, b: string): Promise<boolean> {
  const f = await db.friendship.findFirst({
    where: {
      status: 'ACCEPTED',
      OR: [
        { requesterId: a, addresseeId: b },
        { requesterId: b, addresseeId: a },
      ],
    },
  });
  return Boolean(f);
}

/** 我未读的某好友消息数 */
export async function unreadFrom(userId: string, otherId: string): Promise<number> {
  return db.directMessage.count({
    where: { senderId: otherId, receiverId: userId, readAt: null },
  });
}

/** 我未读私聊总数（导航红点） */
export async function totalUnreadDm(userId: string): Promise<number> {
  return db.directMessage.count({ where: { receiverId: userId, readAt: null } });
}

/** 我与某用户的现有关联（任意方向、任意状态），用于申请去重与删除 */
export async function findRelation(a: string, b: string) {
  return db.friendship.findFirst({
    where: {
      OR: [
        { requesterId: a, addresseeId: b },
        { requesterId: b, addresseeId: a },
      ],
    },
  });
}

/**
 * 各好友发给我的未读数（一次 groupBy 查询取齐）。
 * 好友列表以前是每个好友查一次（N+1），好友一多就是几十次查询。
 */
export async function unreadCountBySender(userId: string): Promise<Map<string, number>> {
  const rows = await db.directMessage.groupBy({
    by: ['senderId'],
    where: { receiverId: userId, readAt: null },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.senderId, r._count._all]));
}
