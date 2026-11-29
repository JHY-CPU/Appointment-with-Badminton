import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { myBookings } from '@/lib/booking';

/** 我的预约 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  return ok(await myBookings(user.id));
}
