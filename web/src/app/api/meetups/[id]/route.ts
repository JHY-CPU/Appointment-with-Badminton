import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

type Params = { params: Promise<{ id: string }> };

const pad = (n: number) => String(n).padStart(2, '0');

/** 约球详情（含参与者与场地预约状态） */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const meetup = await db.meetup.findUnique({
    where: { id },
    include: {
      host: { select: { id: true, name: true } },
      venue: { select: { id: true, name: true, location: true } },
      participants: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!meetup) return fail('约球不存在', 404);

  // 场地预约状态（若指定了场馆场地）
  let booking = null;
  if (meetup.venueId && meetup.courtNo) {
    const b = await db.booking.findFirst({
      where: {
        venueId: meetup.venueId,
        courtNo: meetup.courtNo,
        date: meetup.date,
        startHour: { lt: meetup.endHour },
        endHour: { gt: meetup.startHour },
      },
      include: { user: { select: { name: true } } },
    });
    booking = b
      ? { userName: b.user.name, startHour: b.startHour, endHour: b.endHour }
      : null;
  }

  const ended = (() => {
    const end = new Date(`${meetup.date}T${pad(meetup.endHour)}:00:00`).getTime();
    return Number.isNaN(end) || end <= Date.now();
  })();

  return ok({
    id: meetup.id,
    hostId: meetup.hostId,
    hostName: meetup.host.name,
    venueId: meetup.venueId,
    venueName: meetup.venue?.name ?? null,
    venueLocation: meetup.venue?.location ?? null,
    courtNo: meetup.courtNo,
    date: meetup.date,
    startHour: meetup.startHour,
    endHour: meetup.endHour,
    skillLevel: meetup.skillLevel,
    capacity: meetup.capacity,
    note: meetup.note,
    ended,
    booking,
    participants: meetup.participants.map((p) => ({ userId: p.userId, name: p.user.name })),
  });
}

/** 删除约球（发起人或管理员） */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);
  const meetup = await db.meetup.findUnique({ where: { id } });
  if (!meetup) return fail('约球不存在', 404);
  if (meetup.hostId !== user.id && user.role !== 'ADMIN') return fail('只有发起人可以删除约球', 403);
  await db.meetup.delete({ where: { id } });
  return ok({ deleted: true });
}
