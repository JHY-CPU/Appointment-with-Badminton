'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { Icon } from './icons';

/** 导航栏通知铃铛：未读红点 + 30 秒轮询（页面在后台时暂停） */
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
    // 页面在后台标签页时不轮询，回到前台立即刷新
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    const onFocus = () => {
      if (!document.hidden) void refresh();
    };
    // 通知中心里标记已读 / 删除后立即刷新：router.refresh() 不会重置 layout 里客户端组件的状态
    const onChanged = () => onFocus();
    window.addEventListener('focus', onFocus);
    window.addEventListener('notifications-changed', onChanged);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('notifications-changed', onChanged);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  return (
    <Link
      href="/notifications"
      className="icon-button relative"
      aria-label={unread > 0 ? `通知，${unread} 条未读` : '通知中心'}
      title="通知"
    >
      <Icon name="bell" size={19} />
      {unread > 0 && (
        <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-heat px-1 text-[10px] font-bold text-on-brand">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  );
}
