import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { Empty } from '@/components/ui';
import VenueSettingsForm from './venue-settings-form';
import RecurringApproval from './recurring-approval';

export const dynamic = 'force-dynamic';

export default async function VenueSettingsPage() {
  const user = await getCurrentUser();
  if (user?.role !== 'ADMIN') {
    return (
      <p className="py-24 text-center font-mono text-sm uppercase tracking-[0.3em] text-slate-500">
        ⛔ 仅管理员可访问
      </p>
    );
  }

  const venues = await db.venue.findMany({ orderBy: { createdAt: 'asc' } });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Venue Settings</p>
        <h1 className="mt-1 text-2xl font-black text-white">场馆设置</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          每个场馆独立设置开放时段与预约限额：考试周缩短开放时间、锦标赛期间放宽单笔时长，随时调整。
        </p>
      </div>

      {venues.length === 0 ? (
        <Empty>尚未配置场馆</Empty>
      ) : (
        <div className="space-y-5">
          <RecurringApproval />
          {venues.map((v) => (
            <div key={v.id} className="space-y-2">
              <div className="flex items-center justify-end gap-2">
                <Link
                  href={`/venues/${v.id}/stats`}
                  className="clip-corner-sm border border-edge bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
                >
                  📊 场馆利用率看板
                </Link>
              </div>
              <VenueSettingsForm
                venue={{
                  id: v.id,
                  name: v.name,
                  location: v.location,
                  courtCount: v.courtCount,
                  openHour: v.openHour,
                  closeHour: v.closeHour,
                  maxHoursPerBooking: v.maxHoursPerBooking,
                  maxHoursPerUserPerDay: v.maxHoursPerUserPerDay,
                }}
              />
            </div>
          ))}
        </div>
      )}

      <Link href="/venues" className="inline-block font-mono text-xs text-slate-500 hover:text-volt">
        ← 返回场地预约
      </Link>
    </div>
  );
}
