import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { cancelBooking, BookingError } from '@/lib/booking';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 取消预约（本人或管理员） */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`booking:cancel:${user.id}`, 30, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }
  try {
    await cancelBooking(id, user.id, user.role === 'ADMIN');
    return ok({ cancelled: true });
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, 400);
    throw e;
  }
}
