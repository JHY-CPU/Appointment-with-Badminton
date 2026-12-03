'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';

export interface MobileNavUser {
  id: string;
  name: string;
  role: string;
}

/** 移动端（<lg）汉堡导航：完整导航项 + 我的预约 / 学期报告 + 登录态操作 */
export default function MobileNav({ user }: { user: MobileNavUser | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const close = () => setOpen(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
      close();
      router.refresh();
      router.push('/');
    } finally {
      setLoggingOut(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const links: { href: string; label: string }[] = [
    { href: '/', label: '赛事' },
    { href: '/meetups', label: '约球' },
    ...(user ? [{ href: '/friends', label: '好友' }] : []),
    { href: '/venues', label: '场地预约' },
    { href: '/forum', label: '讨论区' },
    { href: '/leaderboard', label: '积分榜' },
    { href: '/analysis', label: '视频分析' },
    { href: '/bookings', label: '我的预约' },
    ...(user ? [{ href: '/notifications', label: '通知中心' }] : []),
    { href: '/report', label: '学期报告' },
  ];

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? '关闭导航菜单' : '打开导航菜单'}
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        className="flex h-9 w-9 items-center justify-center border border-edge bg-panel text-slate-300 transition-colors hover:border-volt/60 hover:text-volt"
      >
        <span className="relative block h-3.5 w-5" aria-hidden="true">
          <span
            className={`absolute left-0 top-0 h-0.5 w-full bg-current transition-transform ${
              open ? 'translate-y-[6px] rotate-45' : ''
            }`}
          />
          <span
            className={`absolute left-0 top-[6px] h-0.5 w-full bg-current transition-opacity ${
              open ? 'opacity-0' : ''
            }`}
          />
          <span
            className={`absolute bottom-0 left-0 h-0.5 w-full bg-current transition-transform ${
              open ? '-translate-y-[6px] -rotate-45' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div
          id="mobile-nav-panel"
          className="fixed inset-x-0 top-16 z-30 max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-edge bg-ink/95 px-4 py-4 shadow-2xl backdrop-blur-md"
        >
          <nav aria-label="移动端导航" className="grid grid-cols-2 gap-2">
            {links.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={close}
                className="border border-edge bg-panel px-3 py-2.5 text-sm font-semibold text-slate-300 transition-colors hover:border-volt/60 hover:text-volt"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 border-t border-edge pt-4">
            {user ? (
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/users/${user.id}`}
                  onClick={close}
                  className="flex items-center gap-2 border border-edge bg-panel px-3 py-1.5 text-sm transition-colors hover:border-volt/60"
                  title="我的主页"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-volt" />
                  <span className="font-bold text-white">{user.name}</span>
                  {user.role === 'ADMIN' && (
                    <span className="text-[10px] font-black uppercase tracking-widest text-volt">
                      Admin
                    </span>
                  )}
                </Link>
                <Link
                  href="/account/password"
                  onClick={close}
                  className="border border-edge bg-white/[0.03] px-3 py-2 text-sm font-bold text-slate-300 transition-colors hover:border-volt/60 hover:text-volt"
                >
                  修改密码
                </Link>
                <button
                  type="button"
                  onClick={() => void logout()}
                  disabled={loggingOut}
                  className="clip-corner-sm border border-edge bg-white/[0.03] px-3 py-2 text-sm font-bold text-slate-300 transition-colors hover:border-heat/60 hover:text-heat disabled:opacity-40"
                >
                  {loggingOut ? '退出中…' : '退出'}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  onClick={close}
                  className="flex-1 border border-edge bg-white/[0.03] px-3 py-2 text-center text-sm font-semibold text-slate-300 transition-colors hover:border-volt/60 hover:text-volt"
                >
                  登录
                </Link>
                <Link
                  href="/register"
                  onClick={close}
                  className="clip-corner-sm flex-1 bg-volt px-3 py-2 text-center text-sm font-bold text-volt-ink transition-all hover:brightness-110"
                >
                  注册
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
