import { ok } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { totalUnreadDm } from '@/lib/social';

/** 未读私聊总数（导航红点轮询用，轻量） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return ok({ total: 0 });
  return ok({ total: await totalUnreadDm(user.id) });
}
