import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { toDateStr } from '@/lib/booking';
import { Empty, SectionHeader } from '@/components/ui';
import { Icon } from '@/components/icons';
import MeetupCard from './meetup-card';

export const dynamic = 'force-dynamic';

export default async function MeetupsPage() {
  const user = await getCurrentUser();
  const now = new Date();
  const today = toDateStr(now);
  const currentHour = now.getHours();
  const include = {
    host: { select: { id: true, name: true } },
    venue: { select: { name: true } },
    participants: { select: { userId: true } },
  } as const;
  const [upcoming, ended] = await Promise.all([
    db.meetup.findMany({
      where: {
        OR: [
          { date: { gt: today } },
          { date: today, endHour: { gt: currentHour } },
        ],
      },
      include,
      orderBy: [{ date: 'asc' }, { startHour: 'asc' }],
      take: 50,
    }),
    db.meetup.findMany({
      where: {
        OR: [
          { date: { lt: today } },
          { date: today, endHour: { lte: currentHour } },
        ],
      },
      include,
      orderBy: [{ date: 'desc' }, { startHour: 'desc' }],
      take: 50,
    }),
  ]);

  const toRow = (m: (typeof upcoming)[number], ended: boolean) => ({
    id: m.id,
    hostId: m.hostId,
    hostName: m.host.name,
    venueName: m.venue?.name ?? null,
    courtNo: m.courtNo,
    date: m.date,
    startHour: m.startHour,
    endHour: m.endHour,
    skillLevel: m.skillLevel,
    capacity: m.capacity,
    note: m.note,
    joined: m.participants.length,
    joinedByMe: user ? m.participants.some((p) => p.userId === user.id) : false,
    ended,
  });

  return (
    <div className="space-y-8">
      <div className="page-heading">
        <div>
          <h1 >找到合拍的球友</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-subtle">
            选个时间，说说你的水平。无论刚拿起球拍，还是想认真过几招，总有人愿意一起打。
          </p>
        </div>
        {(
          <Link
            href={user ? '/meetups/new' : '/login?next=/meetups/new'}
            className="button-link button-primary"
          >
            <Icon name="plus" size={17} />发起约球
          </Link>
        )}
      </div>

      <section>
        <SectionHeader en="Open" zh={`进行中的约球（${upcoming.length}）`} />
        {upcoming.length === 0 ? (
          <Empty>暂无约球——发一个，等球友来集结！</Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {upcoming.map((m) => <MeetupCard key={m.id} meetup={toRow(m, false)} />)}
          </div>
        )}
      </section>

      {ended.length > 0 && (
        <section>
          <SectionHeader en="Past" zh="已结束" />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {ended.map((m) => <MeetupCard key={m.id} meetup={toRow(m, true)} />)}
          </div>
        </section>
      )}

    </div>
  );
}
