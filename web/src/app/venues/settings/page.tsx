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
      <p className="py-24 text-center font-numeric text-sm text-muted">
         仅管理员可访问
      </p>
    );
  }

  const venues = await db.venue.findMany({ orderBy: { createdAt: 'asc' } });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="mt-1 text-2xl font-semibold text-content">场馆设置</h1>
        <p className="mt-2 text-sm leading-6 text-subtle">
          每个场馆独立设置开放时段与预约限额：考试周缩短开放时间、锦标赛期间放宽单笔时长，随时调整。
        </p>
      </div>

      <Link href="/admin/users" className="inline-block font-numeric text-xs font-bold text-volt hover:underline">
        用户与密码重置 →
      </Link>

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
                  className="button-link border border-edge bg-surface-muted px-3 py-1.5 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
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

      <Link href="/venues" className="inline-block font-numeric text-xs text-muted hover:text-volt">
        ← 返回场地预约
      </Link>
    </div>
  );
}
