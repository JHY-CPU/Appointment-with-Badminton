import { fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { bookingsWorkbook } from '@/lib/export';

/** 预约记录导出（仅管理员） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可导出预约记录', 403);

  const result = await bookingsWorkbook();
  return new Response(new Uint8Array(result.buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="bookings.xlsx"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
    },
  });
}
