import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { todayStr } from '@/lib/booking';
import { SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function VenuesPage() {
  const user = await getCurrentUser();
  const isAdmin = user?.role === 'ADMIN';
  const venues = await db.venue.findMany({
    include: { _count: { select: { bookings: { where: { date: todayStr() } } } } },
    orderBy: { createdAt: 'asc' },
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Court Booking</p>
        <h1 className="mt-1 text-2xl font-black text-white">场地预约</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
          告别「先到先得靠嗓门」——看板上实时显示每一片场地的占用情况与预约人，
          线上锁定时段，杜绝争执。开放时段与预约上限由管理员按场馆设置
          （默认 07:00–22:00 · 单笔最长 3 小时 · 每人每天 4 小时）。
        </p>
      </div>

      <SectionHeader
        en="Venues"
        zh="羽毛球馆"
        right={
          isAdmin ? (
            <Link
              href="/venues/settings"
              className="clip-corner-sm border border-edge bg-white/[0.03] px-3.5 py-2 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
            >
              ⚙ 场馆设置
            </Link>
          ) : undefined
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        {venues.map((v) => (
          <div
            key={v.id}
            className="clip-corner group relative border border-edge bg-panel p-6 transition-all hover:-translate-y-1 hover:border-volt/60 hover:shadow-[0_10px_36px_rgba(0,0,0,0.5)]"
          >
            <span className="absolute left-0 top-0 h-0.5 w-12 bg-volt" />
            <div className="flex items-start justify-between gap-3">
              <Link href={`/venues/${v.id}`} className="min-w-0">
                <h2 className="text-xl font-black text-white transition-colors group-hover:text-volt">
                  {v.name}
                </h2>
                <p className="mt-1 font-mono text-xs text-slate-500">📍 {v.location || '校内'}</p>
              </Link>
              <div className="text-right">
                <div className="text-3xl font-black tabular-nums text-volt">{v.courtCount}</div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                  Courts
                </div>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-mono">
                今日已约 <span className="font-bold text-slate-300">{v._count.bookings}</span> 场次
              </span>
              <div className="flex items-center gap-3">
                {/* 利用率看板仅管理员可见，普通用户界面不变 */}
                {isAdmin && (
                  <Link
                    href={`/venues/${v.id}/stats`}
                    className="clip-corner-sm border border-edge px-2 py-0.5 font-bold text-slate-300 transition-colors hover:border-volt/70 hover:text-volt"
                  >
                    📊 利用率
                  </Link>
                )}
                <Link
                  href={`/venues/${v.id}`}
                  className="font-bold text-flash transition-colors group-hover:text-volt"
                >
                  进入预约看板 →
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>
      {venues.length === 0 && (
        <p className="border border-dashed border-edge px-4 py-10 text-center text-sm text-slate-500">
          尚未配置场馆，请运行 seed 或联系管理员
        </p>
      )}

      {isAdmin && (
        <div className="flex justify-end">
          {/* 文件下载必须用原生 <a>，非页面导航 */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/api/bookings/export"
            className="clip-corner-sm border border-edge bg-white/[0.03] px-4 py-2 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
          >
            ⬇ 导出预约记录（管理员）
          </a>
        </div>
      )}
    </div>
  );
}
