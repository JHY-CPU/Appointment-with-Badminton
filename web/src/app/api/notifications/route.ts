import type { NextRequest } from 'next/server';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { scanNotifications } from '@/lib/notify';

const PAGE_SIZE = 30;

/** 通知列表（分页；读取时扫描提醒类事件） */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  await scanNotifications(user.id);

  const page = Math.max(1, Number(new URL(req.url).searchParams.get('page') ?? 1) || 1);
  const [total, unread] = await Promise.all([
    db.notification.count({ where: { userId: user.id } }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const notifications = await db.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    skip: (Math.min(page, totalPages) - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  return ok({
    unread,
    total,
    page: Math.min(page, totalPages),
    totalPages,
    notifications: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      read: n.read,
      createdAt: n.createdAt.toISOString(),
    })),
  });
}
