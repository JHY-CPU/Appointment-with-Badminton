import Link from 'next/link';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { STATUS_LABELS, STATUS_COLORS, TYPE_LABELS, FORMAT_LABELS, rulesLabel } from '@/lib/labels';
import { Empty, SectionHeader } from '@/components/ui';
import { Icon, type IconName } from '@/components/icons';
import CourtGraphic from '@/components/court-graphic';

export const dynamic = 'force-dynamic';
const FILTERS = ['', 'REGISTRATION', 'IN_PROGRESS', 'GROUPING', 'SCHEDULED', 'FINISHED'];
const shortcuts: { href: string; title: string; desc: string; icon: IconName }[] = [
  { href: '/venues', title: '预约一片场地', desc: '把时间留给打球', icon: 'court' },
  { href: '/meetups', title: '找到你的搭子', desc: '好球，一起打', icon: 'users' },
  { href: '/leaderboard', title: '看看校园积分榜', desc: '每场努力都有记录', icon: 'chart' },
  { href: '/analysis', title: '复盘一场好球', desc: '从回合中找到进步', icon: 'video' },
];

const PAGE_SIZE = 30;

export default async function Home({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const query = await searchParams;
  const { status } = query;
  const active = status && FILTERS.includes(status) ? status : '';
  const user = await getCurrentUser();
  // 按状态筛选后分页：以前一次查出全部赛事并全部渲染，赛事多了首页会越来越慢
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const rows = await db.tournament.findMany({
    where: active ? { status: active } : {},
    include: { organizer: { select: { name: true } }, _count: { select: { registrations: { where: { status: { not: 'WITHDRAWN' } } } } } },
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const shown = rows.slice(0, PAGE_SIZE);
  const hasMore = rows.length > PAGE_SIZE;
  const pageLink = (p: number) =>
    p <= 1 ? (active ? `/?status=${active}#events` : '/#events') : `/?${active ? `status=${active}&` : ''}page=${p}#events`;
  // 各状态的赛事数量（侧栏统计）：只取计数，不载入全部赛事
  const counts: Record<string, number> = Object.fromEntries(FILTERS.map(s => [s, 0]));
  for (const c of await db.tournament.groupBy({ by: ['status'], _count: { _all: true } })) {
    counts[c.status] = c._count._all;
    counts[''] += c._count._all;
  }
  const today = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Shanghai' });

  return <div>
    <div className="home-intro"><div><h1>{user ? `${user.name}，球场见。` : '今天，也去打场球吧。'}</h1><p>赛事、场地与球友，你的校园羽毛球生活都在这里。</p></div><span className="home-date"><Icon name="calendar" size={16} />{today}</span></div>
    <section className="home-hero" aria-label="校园羽毛球">
      <div className="hero-copy"><h2>课表之外，<br />还有你的主场。</h2><p>为一场比赛认真准备，或只是约朋友挥一挥拍。下一场好球，从这里开始。</p><Link href={user ? '/meetups/new' : '/register'} className="button-link">{user ? '约上球友，去打球' : '加入你的校园球场'}<Icon name="arrow" size={17} /></Link></div>
      <div className="hero-court"><CourtGraphic /><div className="hero-court-label"><span />隔网相见，一拍即合。</div></div>
    </section>
    <nav className="home-shortcuts" aria-label="球场快捷入口">{shortcuts.map(item => <Link key={item.href} href={item.href} className="shortcut"><span className="shortcut-icon"><Icon name={item.icon} size={21} /></span><span><strong>{item.title}</strong><small>{item.desc}</small></span><Icon name="diagonal" size={15} /></Link>)}</nav>
    <div className="home-columns">
      <section id="events"><SectionHeader en="Events" zh="校园赛事" right={<Link href={user ? '/tournaments/new' : '/login?next=/tournaments/new'} className="inline-flex min-h-11 items-center gap-1 font-semibold text-volt"><Icon name="plus" size={16} />创建赛事</Link>} />
        <nav className="event-filter" aria-label="筛选赛事状态">{FILTERS.map(s => <Link key={s} href={s ? `/?status=${s}#events` : '/#events'} className={active === s ? 'is-active' : ''} aria-current={active === s ? 'page' : undefined}>{s ? STATUS_LABELS[s] : '全部赛事'}<span>{counts[s]}</span></Link>)}</nav>
        {shown.length === 0 ? <Empty>这里暂时没有{active ? STATUS_LABELS[active] : ''}赛事。<br /><Link className="inline-flex min-h-11 items-center font-semibold text-volt hover:underline" href={user ? '/tournaments/new' : '/login?next=/tournaments/new'}>发起一场校园比赛<Icon name="arrow" size={15} /></Link></Empty> : <div className="event-list">{shown.map(t => <Link key={t.id} href={`/tournaments/${t.id}`} className="event-card">
          <div className="event-date-block">{t.startDate ? <><small>{t.startDate.toLocaleDateString('zh-CN', { month: 'long' })}</small><strong>{t.startDate.getDate().toString().padStart(2, '0')}</strong><small>{t.startDate.toLocaleDateString('zh-CN', { weekday: 'short' })}</small></> : <><Icon name="trophy" size={31} /><small>日期待定</small></>}</div>
          <div className="event-info"><div className="event-title-line"><h3>{t.name}</h3><span className={`ui-badge shrink-0 ${STATUS_COLORS[t.status] ?? ''}`}>{STATUS_LABELS[t.status] ?? t.status}</span></div><div className="event-meta"><span><Icon name="pin" size={14} />{t.venue || '场地待定'}</span><span><Icon name="racket" size={14} />{TYPE_LABELS[t.type]} · {FORMAT_LABELS[t.format]}</span><span>{rulesLabel(t.rulesId)}</span></div><div className="event-bottom"><span>{t.organizer.name} 发起 · {t._count.registrations}/{t.maxPlayers} 人报名</span><strong>查看赛事<Icon name="arrow" size={14} /></strong></div></div>
        </Link>)}</div>}
        {(page > 1 || hasMore) && (
          <nav aria-label="赛事列表分页" className="mt-4 flex items-center justify-between font-numeric text-xs text-muted">
            {page > 1 ? (
              <Link href={pageLink(page - 1)} className="button-link">← 上一页</Link>
            ) : (
              <span />
            )}
            <span>第 {page} 页</span>
            {hasMore ? (
              <Link href={pageLink(page + 1)} className="button-link">下一页 →</Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
      <aside className="home-aside"><section className="aside-panel"><h2>校园赛场，一眼掌握</h2><div className="stat-line"><span>正在报名</span><strong>{counts.REGISTRATION}</strong></div><div className="stat-line"><span>正在进行</span><strong>{counts.IN_PROGRESS}</strong></div><div className="stat-line"><span>累计赛事</span><strong>{counts['']}</strong></div></section><section className="aside-panel aside-rule"><Icon name="racket" size={29} /><h2>每一分，都有据可依。</h2><p>赛事支持 3×21 与 3×15 计分制。报名之前，记得查看该场赛事的规则和时间。</p><Link href="/leaderboard">去看看校园战绩<Icon name="arrow" size={14} /></Link></section></aside>
    </div>
  </div>;
}
