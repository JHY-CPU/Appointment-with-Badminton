import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { myBookings, myWaitlist } from '@/lib/booking';
import { Badge, Empty, SectionHeader } from '@/components/ui';
import { CancelBookingButton, CancelWaitlistButton } from './booking-actions';

export const dynamic = 'force-dynamic';

const pad = (n: number) => String(n).padStart(2, '0');

type BadgeColor = 'gray' | 'green' | 'amber' | 'blue' | 'red';

/** 预约状态：未开始 / 进行中 / 已结束（基于结束时间判断） */
function bookingStatus(b: {
  date: string;
  startHour: number;
  endHour: number;
  upcoming: boolean;
}): { label: string; color: BadgeColor } {
  if (b.upcoming) return { label: '即将到来', color: 'green' };
  const end = new Date(`${b.date}T${pad(b.endHour)}:00:00`).getTime();
  if (Date.now() < end) return { label: '进行中', color: 'blue' };
  return { label: '已结束', color: 'gray' };
}

export default async function BookingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/bookings');

  const [bookings, waitlist] = await Promise.all([myBookings(user.id), myWaitlist(user.id)]);
  const upcoming = bookings
    .filter((b) => b.upcoming)
    .sort((a, b) => `${a.date}${pad(a.startHour)}`.localeCompare(`${b.date}${pad(b.startHour)}`));
  const history = bookings.filter((b) => !b.upcoming);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">My Bookings</p>
        <h1 className="mt-1 text-2xl font-black text-white">我的预约</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
          集中查看你预约的场地时段与候补队列。想约新的时段就去
          <Link href="/venues" className="mx-1 font-bold text-volt hover:underline">
            场地看板
          </Link>
          挑一片空闲场地；已开始的时段无法取消。
        </p>
      </div>

      {/* 即将到来 */}
      <section>
        <SectionHeader
          en="Upcoming"
          zh="即将到来"
          right={
            <Link href="/venues" className="font-mono text-xs text-flash hover:underline">
              去约场地 →
            </Link>
          }
        />
        {upcoming.length === 0 ? (
          <Empty>
            还没有即将到来的预约 ——{' '}
            <Link href="/venues" className="font-bold text-volt hover:underline">
              去场地看板选时段
            </Link>
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {upcoming.map((b) => {
              const status = bookingStatus(b);
              return (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center gap-3 border border-edge bg-panel px-4 py-3 text-sm"
                >
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                    {b.date}
                  </span>
                  <span className="font-bold text-white">{b.venueName}</span>
                  <span className="text-slate-400">{b.courtNo} 号场</span>
                  <span className="font-mono text-volt">
                    {pad(b.startHour)}:00-{pad(b.endHour)}:00
                  </span>
                  <Badge color={status.color}>{status.label}</Badge>
                  {b.note && <span className="truncate text-xs text-slate-500">「{b.note}」</span>}
                  <span className="ml-auto">
                    <CancelBookingButton id={b.id} />
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 历史预约 */}
      <section>
        <SectionHeader
          en="History"
          zh="历史预约"
          right={
            history.length > 0 ? (
              <span className="font-mono text-xs text-slate-600">{history.length} 条</span>
            ) : undefined
          }
        />
        {history.length === 0 ? (
          <Empty>还没有历史预约 —— 预约过场地后，记录会留在这里</Empty>
        ) : (
          <div className="space-y-1.5">
            {history.map((b) => {
              const status = bookingStatus(b);
              return (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center gap-3 border border-edge bg-panel px-4 py-3 text-sm opacity-80"
                >
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                    {b.date}
                  </span>
                  <span className="font-bold text-slate-200">{b.venueName}</span>
                  <span className="text-slate-400">{b.courtNo} 号场</span>
                  <span className="font-mono text-slate-400">
                    {pad(b.startHour)}:00-{pad(b.endHour)}:00
                  </span>
                  <Badge color={status.color}>{status.label}</Badge>
                  {b.note && <span className="truncate text-xs text-slate-500">「{b.note}」</span>}
                  <span className="ml-auto">
                    <Link href="/venues" className="font-mono text-[10px] text-slate-600 hover:text-volt">
                      再来一场 →
                    </Link>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 候补队列 */}
      <section>
        <SectionHeader
          en="Waitlist"
          zh="候补队列"
          right={
            waitlist.length > 0 ? (
              <span className="font-mono text-xs text-slate-600">{waitlist.length} 个时段</span>
            ) : undefined
          }
        />
        {waitlist.length === 0 ? (
          <Empty>
            没有候补中的时段 —— 在看板上点击已被预约的格子即可排队，有人取消时系统会自动为你预约
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {waitlist.map((w) => (
              <div
                key={w.id}
                className="flex flex-wrap items-center gap-3 border border-flash/30 bg-flash/[0.04] px-4 py-3 text-sm"
              >
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                  {w.date}
                </span>
                <span className="font-bold text-white">{w.venueName}</span>
                <span className="text-slate-400">{w.courtNo} 号场</span>
                <span className="font-mono text-flash">
                  {pad(w.startHour)}:00-{pad(w.endHour)}:00
                </span>
                <Badge color="blue">候补中</Badge>
                <span className="ml-auto">
                  <CancelWaitlistButton id={w.id} />
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
