import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { bookCourt, BookingError } from '@/lib/booking';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 预约场地 */
async function __POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多 20 次预约请求，防脚本抢占时段
  if (!rateLimit(`booking:create:${user.id}`, 20, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
  try {
    const booking = await bookCourt({
      userId: user.id,
      venueId: id,
      courtNo: Number(body.courtNo),
      date: String(body.date ?? ''),
      startHour: Number(body.startHour),
      hours: Number(body.hours ?? 1),
      note: typeof body.note === 'string' ? body.note : undefined,
    });
    return ok({ id: booking.id }, 201);
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, 409);
    throw e;
  }
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
