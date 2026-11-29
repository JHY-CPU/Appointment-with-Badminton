import { ok } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { scanNotifications } from '@/lib/notify';

/** 未读通知数（导航铃铛轮询用，轻量） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return ok({ unread: 0 });
  await scanNotifications(user.id);
  const unread = await db.notification.count({ where: { userId: user.id, read: false } });
  return ok({ unread });
}
