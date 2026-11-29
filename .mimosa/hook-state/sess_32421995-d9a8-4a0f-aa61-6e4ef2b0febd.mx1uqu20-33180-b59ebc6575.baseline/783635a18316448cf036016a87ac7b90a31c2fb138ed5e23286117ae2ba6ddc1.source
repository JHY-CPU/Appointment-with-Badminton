import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { joinWaitlist, BookingError, myWaitlist } from '@/lib/booking';

/** 加入候补 / 查询我的候补 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const entry = await joinWaitlist({
      userId: user.id,
      venueId: String(body.venueId ?? ''),
      courtNo: Number(body.courtNo),
      date: String(body.date ?? ''),
      startHour: Number(body.startHour),
      endHour: Number(body.endHour ?? 0),
    });
    return ok({ id: entry.id }, 201);
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, 409);
    throw e;
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  return ok(await myWaitlist(user.id));
}
