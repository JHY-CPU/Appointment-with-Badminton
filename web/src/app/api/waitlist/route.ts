import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { joinWaitlist, BookingError, myWaitlist } from '@/lib/booking';
import { rateLimit } from '@/lib/ratelimit';

/** 加入候补 / 查询我的候补 */
async function __POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (!rateLimit(`waitlist:join:${user.id}`, 20, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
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

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
