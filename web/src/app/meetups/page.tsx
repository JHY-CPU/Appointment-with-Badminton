import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { meetupEnded } from '@/lib/meetup';
import { Card, Empty, SectionHeader } from '@/components/ui';
import MeetupCard from './meetup-card';

export const dynamic = 'force-dynamic';

export default async function MeetupsPage() {
  const user = await getCurrentUser();
  const meetups = await db.meetup.findMany({
    include: {
      host: { select: { id: true, name: true } },
      venue: { select: { name: true } },
      participants: { select: { userId: true } },
    },
    orderBy: [{ date: 'asc' }, { startHour: 'asc' }],
    take: 50,
  });

  const rows = meetups.map((m) => {
    return {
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
      ended: meetupEnded(m.date, m.endHour),
    };
  });
  const upcoming = rows.filter((r) => !r.ended);
  const ended = rows.filter((r) => r.ended).reverse();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Match Up</p>
          <h1 className="mt-1 text-2xl font-black text-white">约球</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            发起约球 → 球友一键加入 → 满员锁定 → 一键去预约场地。
            今晚缺搭子？在这里喊一嗓子。
          </p>
        </div>
        {user && (
          <Link
            href="/meetups/new"
            className="clip-corner-sm bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
          >
            + 发起约球
          </Link>
        )}
      </div>

      <section>
        <SectionHeader en="Open" zh={`进行中的约球（${upcoming.length}）`} />
        {upcoming.length === 0 ? (
          <Empty>暂无约球——发一个，等球友来集结！</Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((r) => (
              <MeetupCard key={r.id} meetup={r} />
            ))}
          </div>
        )}
      </section>

      {ended.length > 0 && (
        <section>
          <SectionHeader en="Past" zh="已结束" />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 opacity-70">
            {ended.map((r) => (
              <MeetupCard key={r.id} meetup={r} />
            ))}
          </div>
        </section>
      )}
      {rows.length === 0 && (
        <Card>
          <Empty>还没有任何约球</Empty>
        </Card>
      )}
    </div>
  );
}
