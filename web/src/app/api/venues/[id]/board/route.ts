import { ok, fail } from '@/lib/api';
import { getBoard, BookingError, bookableDates, todayStr } from '@/lib/booking';

type Params = { params: Promise<{ id: string }> };

/** 预约看板（公开：预约人姓名透明展示，正是消解场地争执的关键） */
export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  const url = new URL(req.url);
  const date = url.searchParams.get('date') ?? todayStr();
  if (!bookableDates().includes(date)) return fail('日期超出可预约范围');
  try {
    return ok(await getBoard(id, date));
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, 404);
    throw e;
  }
}
