'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/client';

/** 导航「好友」链接的未读私聊红点（30 秒轮询） */
export default function FriendsNavBadge() {
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const refresh = async () => {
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
    const timer = setInterval(refresh, 30000);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
    };
  }, []);

  if (total <= 0) return null;
  return (
    <span className="absolute -right-2.5 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-heat px-1 text-[10px] font-black text-white">
      {total > 9 ? '9+' : total}
    </span>
  );
}
