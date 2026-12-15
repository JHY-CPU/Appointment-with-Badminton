import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { todayStr } from '@/lib/booking';

type Params = { params: Promise<{ id: string }> };

function intOrNull(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

/** 更新场馆设置（仅管理员） */
async function __PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  if (user.role !== 'ADMIN') return fail('仅管理员可修改场馆设置', 403);

  const venue = await db.venue.findUnique({ where: { id } });
  if (!venue) return fail('场馆不存在', 404);

  const body = await readJson(req) as Record<string, unknown>;
  const data: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name || name.length > 30) return fail('场馆名需为 1-30 字');
    const dup = await db.venue.findUnique({ where: { name } });
    if (dup && dup.id !== id) return fail('已有同名场馆');
    data.name = name;
  }
  if (body.location !== undefined) {
    data.location = String(body.location).trim().slice(0, 60);
  }
  if (body.courtCount !== undefined) {
    const courtCount = intOrNull(body.courtCount);
    if (courtCount === null || courtCount < 1 || courtCount > 16) return fail('场地数需为 1-16');
    // 缩小场地数时校验：不允许存在场地号超出新范围的未来预约（幽灵预约）
    if (courtCount < venue.courtCount) {
      const ghosts = await db.booking.count({
        where: { venueId: id, courtNo: { gt: courtCount }, date: { gte: todayStr() } },
      });
      if (ghosts > 0) {
        return fail(
          `有 ${ghosts} 笔未来预约的场地号超出新场地数（${courtCount} 片），请先让预约者取消或到看板处理后重试`,
        );
      }
    }
    data.courtCount = courtCount;
  }
  if (body.openHour !== undefined) {
    const openHour = intOrNull(body.openHour);
    if (openHour === null || openHour < 0 || openHour > 23) return fail('开放开始时间需为 0-23');
    data.openHour = openHour;
  }
  if (body.closeHour !== undefined) {
    const closeHour = intOrNull(body.closeHour);
    if (closeHour === null || closeHour < 1 || closeHour > 24) return fail('关门时间需为 1-24');
    data.closeHour = closeHour;
  }
  if (body.maxHoursPerBooking !== undefined) {
    const maxHoursPerBooking = intOrNull(body.maxHoursPerBooking);
    if (maxHoursPerBooking === null || maxHoursPerBooking < 1 || maxHoursPerBooking > 8) {
      return fail('单笔预约上限需为 1-8 小时');
    }
    data.maxHoursPerBooking = maxHoursPerBooking;
  }
  if (body.maxHoursPerUserPerDay !== undefined) {
    const maxHoursPerUserPerDay = intOrNull(body.maxHoursPerUserPerDay);
    if (maxHoursPerUserPerDay === null || maxHoursPerUserPerDay < 1 || maxHoursPerUserPerDay > 12) {
      return fail('每人每天累计上限需为 1-12 小时');
    }
    data.maxHoursPerUserPerDay = maxHoursPerUserPerDay;
  }

  const openHour = (data.openHour as number | undefined) ?? venue.openHour;
  const closeHour = (data.closeHour as number | undefined) ?? venue.closeHour;
  if (openHour >= closeHour) return fail('关门时间必须晚于开放时间');
  const maxHoursPerBooking = (data.maxHoursPerBooking as number | undefined) ?? venue.maxHoursPerBooking;
  if (maxHoursPerBooking > closeHour - openHour) {
    return fail('单笔预约上限不能超过单日开放时长');
  }

  // 开放时段调整：不允许留下不在新时段内的未来预约（否则看板上会出现幽灵预约）
  const hoursChanged =
    (data.openHour !== undefined && openHour !== venue.openHour) ||
    (data.closeHour !== undefined && closeHour !== venue.closeHour);
  if (hoursChanged) {
    const outside = await db.booking.count({
      where: {
        venueId: id,
        date: { gte: todayStr() },
        OR: [{ startHour: { lt: openHour } }, { endHour: { gt: closeHour } }],
      },
    });
    if (outside > 0) {
      return fail(`还有 ${outside} 个未来预约不在新的开放时段内，请先处理后再修改`);
    }
  }
  // 单笔上限调小：不允许留下时长超过新上限的未来预约
  if (data.maxHoursPerBooking !== undefined && maxHoursPerBooking < venue.maxHoursPerBooking) {
    const future = await db.booking.findMany({
      where: { venueId: id, date: { gte: todayStr() } },
      select: { startHour: true, endHour: true },
    });
    const over = future.filter((b) => b.endHour - b.startHour > maxHoursPerBooking).length;
    if (over > 0) {
      return fail(`还有 ${over} 个未来预约的时长超过新的单笔上限，请先处理后再修改`);
    }
  }

  const updated = await db.venue.update({ where: { id }, data });
  return ok({
    id: updated.id,
    name: updated.name,
    location: updated.location,
    courtCount: updated.courtCount,
    openHour: updated.openHour,
    closeHour: updated.closeHour,
    maxHoursPerBooking: updated.maxHoursPerBooking,
    maxHoursPerUserPerDay: updated.maxHoursPerUserPerDay,
  });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const PATCH = withBodyLimit(__PATCH);
