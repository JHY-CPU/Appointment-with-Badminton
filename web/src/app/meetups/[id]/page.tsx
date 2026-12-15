import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { meetupEnded } from '@/lib/meetup';
import { Icon } from '@/components/icons';
import { Badge, Card } from '@/components/ui';
import MeetupActions from './meetup-actions';

export const dynamic = 'force-dynamic';

const pad = (n: number) => String(n).padStart(2, '0');

export default async function MeetupDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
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
  if (!meetup) notFound();

  const ended = meetupEnded(meetup.date, meetup.endHour);
  const full = meetup.participants.length >= meetup.capacity;
  const joinedByMe = !!user && meetup.participants.some((p) => p.userId === user.id);

  // 场地预约状态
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
    booking = b ? { userName: b.user.name } : null;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/meetups" className="inline-block font-numeric text-xs text-muted hover:text-volt">
        ← 返回约球列表
      </Link>

      <Card className="p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-numeric text-lg font-semibold text-content">
              {meetup.date.slice(5)} {pad(meetup.startHour)}:00-{pad(meetup.endHour)}:00
            </p>
            <p className="mt-1 text-sm text-subtle">
              {meetup.venue ? (
                <>
                  <Icon name="pin" size={15} className="mr-1 inline" />{meetup.venue.name}
                  {meetup.courtNo ? ` ${meetup.courtNo} 号场` : ''}
                  {meetup.venue.location && <span className="text-muted">（{meetup.venue.location}）</span>}
                </>
              ) : (
                <><Icon name="pin" size={15} className="mr-1 inline" />场地待定</>
              )}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            {ended ? (
              <Badge color="gray">已结束</Badge>
            ) : full ? (
              <Badge color="amber">已满员</Badge>
            ) : (
              <Badge color="green">集结中 {meetup.participants.length}/{meetup.capacity}</Badge>
            )}
            <Badge color="blue">{meetup.skillLevel}</Badge>
          </div>
        </div>

        {meetup.note && (
          <p className="mt-4 rounded-lg border border-volt/20 bg-surface-muted px-4 py-3 text-sm leading-6 text-subtle">
            {meetup.note}
          </p>
        )}

        {/* 参与者 */}
        <div className="mt-6">
          <h3 className="mb-3 font-semibold text-content">
            参与者（{meetup.participants.length}/{meetup.capacity}）
          </h3>
          <div className="flex flex-wrap gap-2">
            {meetup.participants.map((p) => (
              <Link
                key={p.id}
                href={`/users/${p.userId}`}
                className="flex items-center gap-2 border border-edge bg-surface-soft px-3 py-1.5 text-sm font-bold text-content transition-colors hover:border-volt/60 hover:text-volt"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-volt" />
                {p.user.name}
                {p.userId === meetup.hostId && (
                  <span className="font-numeric text-xs text-flash">Host</span>
                )}
              </Link>
            ))}
            {Array.from({ length: Math.max(0, meetup.capacity - meetup.participants.length) }, (_, i) => (
              <span
                key={`empty-${i}`}
                className="border border-dashed border-edge px-3 py-1.5 text-sm text-muted"
              >
                等待加入…
              </span>
            ))}
          </div>
        </div>

        {/* 场地预约联动 */}
        {meetup.venueId && !ended && (
          <div className="mt-6 border border-edge bg-surface-soft px-4 py-3.5">
            {booking ? (
              <p className="text-sm text-subtle">
                <Icon name="court" size={16} className="mr-1 inline" />场地已由 <span className="font-bold text-volt">{booking.userName}</span> 预约锁定，放心开打
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-amber-300"><Icon name="court" size={16} className="mr-1 inline" />该时段场地还没人预约，先到先得！</p>
                <Link
                  href={`/venues/${meetup.venueId}?date=${meetup.date}${meetup.courtNo ? `&court=${meetup.courtNo}` : ''}&hour=${meetup.startHour}`}
                  className="button-link bg-flash px-3.5 py-2 text-xs font-bold text-on-brand transition-colors hover:brightness-110"
                >
                  去预约场地 →
                </Link>
              </div>
            )}
          </div>
        )}

        {/* 操作 */}
        {user && !ended && (
          <div className="mt-6">
            <MeetupActions
              meetupId={meetup.id}
              isHost={user.id === meetup.hostId}
              joinedByMe={joinedByMe}
              full={full}
            />
          </div>
        )}
        {!user && !ended && (
          <p className="mt-6 text-sm text-muted">
            <Link href={`/login?next=${encodeURIComponent(`/meetups/${id}`)}`} className="font-bold text-volt hover:underline">
              登录
            </Link>
            后加入约球
          </p>
        )}
      </Card>
    </div>
  );
}
