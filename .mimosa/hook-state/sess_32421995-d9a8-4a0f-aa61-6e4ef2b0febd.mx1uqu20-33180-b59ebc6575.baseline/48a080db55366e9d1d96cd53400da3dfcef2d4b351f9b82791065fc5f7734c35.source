import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { cancelWaitlist, BookingError } from '@/lib/booking';

type Params = { params: Promise<{ id: string }> };

/** 取消候补 */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  try {
    await cancelWaitlist(id, user.id);
    return ok({ cancelled: true });
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, 400);
    throw e;
  }
}
