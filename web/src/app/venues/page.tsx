import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { todayStr } from '@/lib/booking';
import { Empty } from '@/components/ui';
import { Icon } from '@/components/icons';
import CourtGraphic from '@/components/court-graphic';

export const dynamic = 'force-dynamic';
export default async function VenuesPage() {
  const user = await getCurrentUser();
  const isAdmin = user?.role === 'ADMIN';
  const venues = await db.venue.findMany({
    include: { _count: { select: { bookings: { where: { date: todayStr() } } } } },
    orderBy: { createdAt: 'asc' },
  });
  return <div className="space-y-7">
    <div className="page-heading"><div><h1>给下一场球，留个位置。</h1><p>选择场馆，查看空闲时段。约好时间，把剩下的交给球场。</p></div><div className="page-heading-actions"><Link href="/bookings" className="button-link button-secondary"><Icon name="calendar" size={17} />我的预约</Link>{isAdmin && <Link href="/venues/settings" className="button-link button-secondary"><Icon name="settings" size={17} />场馆设置</Link>}</div></div>
    {venues.length === 0 ? <Empty>场馆暂未开放，请联系校园管理员。</Empty> : <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">{venues.map(v => <article key={v.id} className="venue-card"><Link href={`/venues/${v.id}`} className="venue-visual" aria-label={`查看${v.name}的空闲场地`}><div><strong>{v.courtCount.toString().padStart(2, '0')}</strong><span>片羽毛球场地</span></div><CourtGraphic /></Link><div className="venue-content"><h2><Link href={`/venues/${v.id}`} className="hover:text-volt">{v.name}</Link></h2><p><Icon name="pin" size={15} />{v.location || '校内场馆'}</p><div className="venue-footer"><span>今日已有 <strong className="font-numeric text-content">{v._count.bookings}</strong> 笔预约</span><Link href={`/venues/${v.id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-volt">查看空闲时段<Icon name="arrow" size={16} /></Link></div>{isAdmin && <Link href={`/venues/${v.id}/stats`} className="mt-2 inline-flex min-h-11 items-center gap-2 text-xs text-subtle hover:text-volt"><Icon name="chart" size={15} />场地利用率</Link>}</div></article>)}</div>}
    <div className="notice-strip"><Icon name="clock" size={20} /><p>各场馆的开放时间、预约时长和每日上限可能不同，请在预约看板查看。行程有变时，记得及时取消，把场地留给需要的球友。</p></div>
    {isAdmin && <div className="flex justify-end">{/* File download, not an app navigation. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/bookings/export" className="button-link button-secondary"><Icon name="file" size={16} />导出预约记录</a></div>}
  </div>;
}
