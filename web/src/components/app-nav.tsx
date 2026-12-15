'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import FriendsNavBadge from './friends-nav-badge';
import { BrandMark, Icon, type IconName } from './icons';

export const mainNav: { href: string; label: string; icon: IconName; private?: boolean }[] = [
  { href: '/', label: '赛事中心', icon: 'trophy' },
  { href: '/venues', label: '场地预约', icon: 'court' },
  { href: '/meetups', label: '找人约球', icon: 'racket' },
  { href: '/forum', label: '球友社区', icon: 'chat' },
  { href: '/leaderboard', label: '校园积分榜', icon: 'chart' },
  { href: '/analysis', label: '视频复盘', icon: 'video' },
];

export function isNavActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' || pathname.startsWith('/tournaments') : pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppNav({ user }: { user: { id: string; name: string; role: string } | null }) {
  const pathname = usePathname();
  const personalNav: typeof mainNav = [
    { href: '/bookings', label: '我的预约', icon: 'calendar' },
    { href: '/friends', label: '好友与私信', icon: 'users' },
    { href: '/report', label: '学期运动报告', icon: 'file' },
  ];
  const renderLink = (item: (typeof mainNav)[number]) => <Link key={item.href} href={item.href} className={`nav-item ${isNavActive(pathname, item.href) ? 'is-active' : ''}`} aria-current={isNavActive(pathname, item.href) ? 'page' : undefined}><Icon name={item.icon} /><span>{item.label}</span>{item.href === '/friends' && user && <FriendsNavBadge />}{isNavActive(pathname, item.href) && <span className="nav-active-dot" />}</Link>;

  return <aside className="app-sidebar" aria-label="主导航">
    <Link href="/" className="brand"><span className="brand-symbol"><BrandMark /></span><span><strong>羽你有约</strong><small>校园里，球场见。</small></span></Link>
    <div className="sidebar-links"><nav aria-label="校园羽毛球">{mainNav.map(renderLink)}</nav><div className="nav-divider" /><p className="nav-group-label">我的运动</p><nav aria-label="个人中心">{personalNav.map(renderLink)}</nav></div>
    <div className="sidebar-bottom">
      <Link href={user ? '/meetups/new' : '/register'} className="sidebar-invitation"><Icon name="racket" size={27} /><strong>好球，值得一起打。</strong><span>{user ? '约上球友，下一场见' : '加入你的校园羽球圈'}<Icon name="arrow" size={16} /></span></Link>
      {user ? <Link className="sidebar-profile" href={`/users/${user.id}`}><span className="avatar">{user.name.slice(0, 1)}</span><span><strong>{user.name}</strong><small>{user.role === 'ADMIN' ? '校园管理员' : '校园球友'}</small></span><Icon name="diagonal" size={18} /></Link> : <p className="sidebar-footnote">挥拍之间，认识更多可能。</p>}
    </div>
  </aside>;
}

export function PageBreadcrumb() {
  const pathname = usePathname();
  const current = mainNav.find(item => isNavActive(pathname, item.href));
  const personal = pathname.startsWith('/friends') || pathname.startsWith('/chat') ? '好友与私信' : pathname.startsWith('/bookings') ? '我的预约' : pathname.startsWith('/report') ? '学期运动报告' : pathname.startsWith('/notifications') ? '通知中心' : pathname.startsWith('/account') ? '账号安全' : pathname.startsWith('/users') ? '球友主页' : pathname.startsWith('/share') ? '分享运动记录' : pathname.startsWith('/admin') ? '管理后台' : pathname === '/login' ? '登录账号' : pathname === '/register' ? '加入羽你有约' : '校园羽毛球';
  return <div className="page-breadcrumb"><span>校园运动</span><span aria-hidden="true">/</span><strong>{current?.label ?? personal}</strong></div>;
}
