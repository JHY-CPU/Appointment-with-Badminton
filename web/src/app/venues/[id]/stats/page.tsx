import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { getCurrentUser } from '@/lib/auth';
import { computeVenueStats, MAX_RANGE_DAYS } from '@/lib/venue-stats';
import { Badge, Button, Card, Empty, Input, SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function weekdayOf(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS[d.getDay()];
}

/** searchParams 可能是数组（?from=a&from=b），取第一个值 */
function firstParam(value?: string | string[]): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function utilizationPercent(hours: number, capacity: number): number {
  return capacity > 0 ? Math.round((hours / capacity) * 1000) / 10 : 0;
}

/** 横向利用率条：宽度即百分比（超 100% 截断到满格） */
function UtilizationBar({ pct, flash = false }: { pct: number; flash?: boolean }) {
  const width = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return (
    <div className="h-2 w-full overflow-hidden rounded-sm bg-white/[0.06]">
      <div
        className={`h-full ${flash ? 'bg-flash' : 'bg-volt'}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function SummaryCard({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-500">{label}</p>
      <p className="mt-1 font-mono text-3xl font-black tabular-nums text-white">{value}</p>
      {sub && <p className="mt-1 font-mono text-[10px] text-slate-500">{sub}</p>}
    </Card>
  );
}

export default async function VenueStatsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (user?.role !== 'ADMIN') {
    return (
      <p className="py-24 text-center font-mono text-sm uppercase tracking-[0.3em] text-slate-500">
        ⛔ 仅管理员可查看
      </p>
    );
  }

  const { id } = await params;
  const query = await searchParams;
  const stats = await computeVenueStats(id, firstParam(query.from), firstParam(query.to));
  if (!stats) notFound();

  const openSpan = Math.max(0, stats.closeHour - stats.openHour);
  const perCourtCapacity = stats.days * openSpan;
  const exportHref = `/api/venues/${stats.venue.id}/stats/export?from=${stats.from}&to=${stats.to}`;
  const empty = stats.totals.bookings === 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* 页头 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">
              Venue Utilization
            </p>
            <Badge color="blue">管理员视图</Badge>
          </div>
          <h1 className="mt-1 text-2xl font-black text-white">
            {stats.venue.name} · 利用率看板
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            统计周期{' '}
            <span className="font-mono text-slate-300">
              {stats.from} ~ {stats.to}
            </span>
            （{stats.days} 天）· 场地 {stats.courtCount} 片 · 开放 {pad2(stats.openHour)}:00-
            {pad2(stats.closeHour)}:00 · 利用率 = 已约小时 ÷ 容量小时
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/venues/settings"
            className="clip-corner-sm border border-edge bg-white/[0.03] px-3 py-2 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
          >
            ⚙ 场馆设置
          </Link>
          {/* 文件下载用原生 <a>（API 路由，非页面导航） */}
          <a
            href={exportHref}
            className="clip-corner-sm border border-volt/60 bg-volt/10 px-3.5 py-2 text-xs font-bold text-volt transition-colors hover:bg-volt hover:text-volt-ink"
          >
            ⬇ 导出 Excel
          </a>
        </div>
      </div>

      {/* 日期范围筛选 */}
      <Card className="p-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="block w-40">
            <span className="mb-1 block text-xs font-semibold text-slate-400">开始日期</span>
            <Input type="date" name="from" defaultValue={stats.from} />
          </label>
          <label className="block w-40">
            <span className="mb-1 block text-xs font-semibold text-slate-400">结束日期</span>
            <Input type="date" name="to" defaultValue={stats.to} />
          </label>
          <Button type="submit" variant="primary" size="md">
            应用筛选
          </Button>
          <Link
            href={`/venues/${stats.venue.id}/stats`}
            className="px-2 py-2 text-xs font-bold text-slate-500 transition-colors hover:text-volt"
          >
            重置默认 30 天
          </Link>
          <span className="ml-auto font-mono text-[10px] text-slate-600">
            最长 {MAX_RANGE_DAYS} 天 · 非法日期自动回退默认
          </span>
        </form>
      </Card>

      {/* 顶部汇总卡 */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <SummaryCard
          label="整体利用率"
          value={<span className="text-volt">{stats.utilizationPct.toFixed(1)}%</span>}
          sub="已约小时 ÷ 容量小时"
        />
        <SummaryCard
          label="已约 / 容量"
          value={
            <>
              {stats.bookedHours}
              <span className="text-lg text-slate-500"> / {stats.capacityHours}</span>
              <span className="ml-1 text-base text-slate-500">h</span>
            </>
          }
          sub={`每日容量 ${stats.courtCount * openSpan} 小时`}
        />
        <SummaryCard label="预约数" value={stats.totals.bookings} sub={empty ? '暂无预约' : '周期内有效预约'} />
        <SummaryCard
          label="统计范围"
          value={<span className="text-2xl">{stats.days} 天</span>}
          sub={`${stats.courtCount} 片场地 × 每日 ${openSpan} 小时`}
        />
      </div>

      {empty ? (
        <Empty>该统计周期内暂无预约记录，调整日期范围或等待更多预约后再来查看。</Empty>
      ) : (
        <>
          {/* 按日期 */}
          <section>
            <SectionHeader
              en="By Date"
              zh="按日期"
              right={<Badge color="green">{stats.days} 天</Badge>}
            />
            <Card className="p-4">
              <div className="max-h-[28rem] space-y-2.5 overflow-y-auto pr-1">
                {stats.byDate.map((day) => (
                  <div key={day.date} className="flex items-center gap-3">
                    <span className="w-32 shrink-0 font-mono text-xs text-slate-300">
                      {day.date.slice(5)}{' '}
                      <span className="text-slate-600">{weekdayOf(day.date)}</span>
                    </span>
                    <div className="flex-1">
                      <UtilizationBar pct={day.utilizationPct} />
                    </div>
                    <span className="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-slate-300">
                      {day.utilizationPct.toFixed(1)}%
                    </span>
                    <span className="hidden w-24 shrink-0 text-right font-mono text-[10px] text-slate-500 sm:block">
                      {day.hours}h · {day.bookings} 单
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </section>

          {/* 按时段 */}
          <section>
            <SectionHeader
              en="By Hour"
              zh="按时段"
              right={
                <span className="font-mono text-[10px] text-slate-500">
                  {pad2(stats.openHour)}:00 - {pad2(stats.closeHour)}:00
                </span>
              }
            />
            <Card className="p-4">
              <div className="space-y-2.5">
                {stats.byHour.map((slot) => (
                  <div key={slot.hour} className="flex items-center gap-3">
                    <span className="w-16 shrink-0 font-mono text-xs text-slate-300">
                      {pad2(slot.hour)}:00
                    </span>
                    <div className="flex-1">
                      <UtilizationBar pct={slot.utilizationPct} flash />
                    </div>
                    <span className="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-slate-300">
                      {slot.utilizationPct.toFixed(1)}%
                    </span>
                    <span className="hidden w-24 shrink-0 text-right font-mono text-[10px] text-slate-500 sm:block">
                      {slot.bookings} 单 · {slot.hours}h
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </section>

          {/* 按场地 */}
          <section>
            <SectionHeader en="By Court" zh="按场地" />
            <Card className="!p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead>
                    <tr className="border-b border-edge text-left text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                      <th className="py-3 pr-3 pl-5">场地</th>
                      <th className="py-3 pr-3">已约小时</th>
                      <th className="py-3 pr-3">预约数</th>
                      <th className="py-3 pr-5">利用率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.byCourt.map((court) => {
                      const pct = utilizationPercent(court.hours, perCourtCapacity);
                      return (
                        <tr key={court.courtNo} className="border-b border-edge/50">
                          <td className="py-2.5 pr-3 pl-5 font-mono font-bold text-white">
                            Court {court.courtNo}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-300">
                            {court.hours} / {perCourtCapacity} h
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-400">
                            {court.bookings}
                          </td>
                          <td className="py-2.5 pr-5">
                            <div className="flex items-center gap-2">
                              <div className="w-40">
                                <UtilizationBar pct={pct} />
                              </div>
                              <span className="w-12 text-right font-mono text-xs tabular-nums text-slate-300">
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </section>
        </>
      )}

      <div className="flex items-center justify-between">
        <Link
          href={`/venues/${stats.venue.id}`}
          className="font-mono text-xs text-slate-500 transition-colors hover:text-volt"
        >
          ← 返回预约看板
        </Link>
        <Link
          href="/venues"
          className="font-mono text-xs text-slate-500 transition-colors hover:text-volt"
        >
          全部场馆 →
        </Link>
      </div>
    </div>
  );
}
