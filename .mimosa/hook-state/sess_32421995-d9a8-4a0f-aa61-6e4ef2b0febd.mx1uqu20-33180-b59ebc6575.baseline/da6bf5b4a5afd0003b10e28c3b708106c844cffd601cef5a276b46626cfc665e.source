import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { bookCourt, BookingError } from '@/lib/booking';

type Params = { params: Promise<{ id: string }> };

/** 预约场地 */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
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
