import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { bookableDates, toDateStr } from '@/lib/booking';
import { MEETUP_SKILL_LEVELS, meetupEnded } from '@/lib/meetup';
import { rateLimit } from '@/lib/ratelimit';

/** 约球列表（含参加人数，按时间正序） */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get('scope') ?? 'all';
  const now = new Date();
  const today = toDateStr(now);
  const meetups = await db.meetup.findMany({
    where:
      scope === 'upcoming'
        ? {
            OR: [
              { date: { gt: today } },
              { date: today, endHour: { gt: now.getHours() } },
            ],
          }
        : undefined,
    include: {
      host: { select: { id: true, name: true } },
      venue: { select: { name: true } },
      _count: { select: { participants: true } },
    },
    orderBy: [{ date: 'asc' }, { startHour: 'asc' }],
    take: 50,
  });

  const rows = meetups
    .map((m) => ({
      id: m.id,
      hostId: m.hostId,
      hostName: m.host.name,
      venueId: m.venueId,
      venueName: m.venue?.name ?? null,
      courtNo: m.courtNo,
      date: m.date,
      startHour: m.startHour,
      endHour: m.endHour,
      skillLevel: m.skillLevel,
      capacity: m.capacity,
      note: m.note,
      joined: m._count.participants,
      full: m._count.participants >= m.capacity,
      ended: meetupEnded(m.date, m.endHour),
      createdAt: m.createdAt.toISOString(),
    }))
    .filter((m) => (scope === 'upcoming' ? !m.ended : true));

  return ok(rows);
}

/** 发起约球（发起人自动成为第一位参与者） */
async function __POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  // 每用户每分钟最多发 5 场约球，防刷屏
  if (!rateLimit(`meetup:create:${user.id}`, 5, 60 * 1000)) {
    return fail('发起约球过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;

  const date = String(body.date ?? '');
  const startHour = Number(body.startHour);
  const endHour = Number(body.endHour);
  const capacity = Number(body.capacity ?? 4);
  const skillLevel = MEETUP_SKILL_LEVELS.includes(String(body.skillLevel) as never)
    ? String(body.skillLevel)
    : '不限';
  const venueId = body.venueId ? String(body.venueId) : null;
  const courtNo = body.courtNo ? Number(body.courtNo) : null;
  const note = String(body.note ?? '').slice(0, 100);

  if (!bookableDates().includes(date)) return fail('只能发起今天起 14 天内的约球');
  if (!Number.isInteger(capacity) || capacity < 2 || capacity > 8) return fail('人数需为 2-8 人');

  // 时段校验：选定场馆时使用该馆的开放时段设置；未选场馆用默认 07:00-22:00
  let venue = null;
  if (venueId) {
    venue = await db.venue.findUnique({ where: { id: venueId } });
    if (!venue) return fail('场馆不存在');
    if (courtNo !== null && (!Number.isInteger(courtNo) || courtNo < 1 || courtNo > venue.courtCount)) {
      return fail('场地号不正确');
    }
  }
  const openH = venue?.openHour ?? 7;
  const closeH = venue?.closeHour ?? 22;
  const p2 = (n: number) => String(n).padStart(2, '0');
  if (!Number.isInteger(startHour) || startHour < openH || startHour >= closeH) {
    return fail(`开始时间需在 ${p2(openH)}:00-${p2(closeH)}:00 之间${venue ? `（${venue.name} 开放时段）` : ''}`);
  }
  if (!Number.isInteger(endHour) || endHour <= startHour || endHour > closeH) {
    return fail(`结束时间需晚于开始时间且在 ${p2(closeH)}:00 前`);
  }

  const meetup = await db.$transaction(async (tx) => {
    const m = await tx.meetup.create({
      data: { hostId: user.id, venueId, courtNo, date, startHour, endHour, skillLevel, capacity, note },
    });
    await tx.meetupParticipant.create({ data: { meetupId: m.id, userId: user.id } });
    return m;
  });

  return ok({ id: meetup.id }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
