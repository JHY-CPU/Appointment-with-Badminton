'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/client';

/** 导航「好友」链接的未读私聊红点（30 秒轮询） */
export default function FriendsNavBadge() {
  const [total, setTotal] = useState(0);

  useEffect(() => {
    // 红点只出现在桌面侧边栏里（宽度 ≥ 1024px 才显示，见 globals.css）：
    // 手机上组件照样挂载，但没有必要每 30 秒空跑一次请求
    const desktop = window.matchMedia('(min-width: 1024px)');
    const refresh = async () => {
      if (document.hidden || !desktop.matches) return;
      try {
        const d = await api<{ total: number }>('/api/chat/unread-total');
        setTotal(d.total);
      } catch {
        // 静默
      }
    };
    const t0 = setTimeout(() => {
      void refresh();
    }, 0);
    const timer = setInterval(() => {
      void refresh();
    }, 30000);
    // 回到前台、或窗口变宽到侧边栏出现时立即刷新
    const onVisible = () => {
      void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    desktop.addEventListener('change', onVisible);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      desktop.removeEventListener('change', onVisible);
    };
  }, []);

  if (total <= 0) return null;
  return (
    <span className="ml-auto shrink-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-heat px-1 text-xs font-semibold text-on-brand">
      {total > 9 ? '9+' : total}
    </span>
  );
}
