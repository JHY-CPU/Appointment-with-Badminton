import type { NextRequest } from 'next/server';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { computeVenueStats } from '@/lib/venue-stats';

type Params = { params: Promise<{ id: string }> };

/**
 * 场馆利用率统计（仅管理员）。
 * GET /api/venues/[id]/stats?from=YYYY-MM-DD&to=YYYY-MM-DD
 * 返回 { ok:true, data: VenueStats }；非法日期范围自动回退默认最近 30 天。
 */
export async function GET(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可查看场馆利用率', 403);

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const stats = await computeVenueStats(id, searchParams.get('from'), searchParams.get('to'));
  if (!stats) return fail('场馆不存在', 404);

  return ok(stats);
}
