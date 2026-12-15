"use client";

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { mainNav, isNavActive } from './app-nav';
import { Icon, type IconName } from './icons';

export interface MobileNavUser { id: string; name: string; role: string }

export default function MobileNav({ user }: { user: MobileNavUser | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);

  async function logout() {
    setLoggingOut(true);
    setError('');
    try {
      await api('/api/auth/logout', { method: 'POST' });
      close(); router.refresh(); router.push('/');
    } catch { setError('退出失败，请重试。'); }
    finally { setLoggingOut(false); }
  }

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)'));
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    const resize = () => { if (window.innerWidth >= 1024) setOpen(false); };
    // 浏览器后退 / 前进不经过菜单里的链接：路由变了抽屉也要收起，否则遮罩一直盖在新页面上
    const popState = () => setOpen(false);
    document.addEventListener('keydown', keydown);
    window.addEventListener('resize', resize);
    window.addEventListener('popstate', popState);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', keydown);
      window.removeEventListener('resize', resize);
      window.removeEventListener('popstate', popState);
      trigger?.focus();
    };
  }, [open]);

  const links: { href: string; label: string; icon: IconName }[] = [
    ...mainNav,
    { href: '/bookings', label: '我的预约', icon: 'calendar' },
    { href: '/friends', label: '好友与私信', icon: 'users' },
    { href: '/report', label: '学期运动报告', icon: 'file' },
    ...(user ? [{ href: '/notifications', label: '通知中心', icon: 'bell' as const }] : []),
  ];

  return <div className="lg:hidden">
    <button ref={triggerRef} type="button" onClick={() => setOpen(v => !v)} aria-label={open ? '关闭导航菜单' : '打开导航菜单'} aria-expanded={open} aria-controls="mobile-nav-panel" className="icon-button"><Icon name={open ? 'close' : 'menu'} /></button>
    {open && <>
      <div className="mobile-nav-backdrop" onClick={close} aria-hidden="true" />
      <div ref={panelRef} id="mobile-nav-panel" role="dialog" aria-modal="true" aria-label="导航菜单" tabIndex={-1} className="mobile-nav-panel focus:outline-none">
        <div className="mb-5 flex items-center justify-between"><strong>球场导航</strong><button type="button" onClick={close} aria-label="关闭导航菜单" className="icon-button"><Icon name="close" /></button></div>
        <nav aria-label="移动端导航" className="mobile-nav-links">{links.map(item => <Link key={item.href} href={item.href} onClick={close} className={`nav-item ${isNavActive(pathname, item.href) ? 'is-active' : ''}`} aria-current={isNavActive(pathname, item.href) ? 'page' : undefined}><Icon name={item.icon} /><span>{item.label}</span></Link>)}</nav>
        <div className="mobile-nav-account">{user ? <>
          <Link href={`/users/${user.id}`} onClick={close} className="flex min-w-0 items-center gap-3"><span className="avatar">{user.name.slice(0, 1)}</span><span className="truncate font-semibold">{user.name}</span><Icon name="diagonal" size={16} /></Link>
          <div className="flex gap-2"><Link href="/account/password" onClick={close} className="button-link button-secondary flex-1">修改密码</Link><button onClick={() => void logout()} disabled={loggingOut} className="ui-button button-secondary flex-1">{loggingOut ? '退出中…' : '退出登录'}</button></div>
          {error && <p role="alert" className="text-sm text-heat">{error}</p>}
        </> : <div className="flex gap-2"><Link href="/login" onClick={close} className="button-link button-secondary flex-1">登录</Link><Link href="/register" onClick={close} className="button-link button-primary flex-1">加入球场</Link></div>}</div>
      </div>
    </>}
  </div>;
}
