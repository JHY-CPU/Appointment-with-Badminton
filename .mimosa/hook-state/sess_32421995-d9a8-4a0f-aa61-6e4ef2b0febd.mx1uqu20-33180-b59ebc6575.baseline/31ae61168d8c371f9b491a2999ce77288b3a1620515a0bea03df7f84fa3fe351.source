'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';

/** 导航栏通知铃铛：未读红点 + 30 秒轮询 */
export default function NotificationBell() {
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ unread: number }>('/api/notifications/unread-count');
      setUnread(d.unread);
    } catch {
      // 静默
    }
  }, []);

  useEffect(() => {
    const t0 = setTimeout(() => {
      void refresh();
    }, 0);
    const timer = setInterval(refresh, 30000);
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  return (
    <Link
      href="/notifications"
      className="relative flex h-9 w-9 items-center justify-center border border-edge bg-panel text-base transition-colors hover:border-volt/60"
      title="通知"
    >
      🔔
      {unread > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-heat px-1 text-[10px] font-black text-white">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  );
}
