'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { Button } from '@/components/ui';

/** 未读数变了：通知后顶栏铃铛立即刷新（router.refresh() 不会重置 layout 里客户端组件的状态） */
function notifyNotificationsChanged() {
  window.dispatchEvent(new Event('notifications-changed'));
}

/** 全部已读 + 单条删除（通知中心操作区） */
export function NotificationActions({ hasUnread }: { hasUnread: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasUnread) return;
    // 打开页面 1.5s 后自动标记已读（给用户一点时间看到未读状态）
    const t = setTimeout(async () => {
      try {
        await api('/api/notifications/read-all', { method: 'POST' });
        notifyNotificationsChanged();
        router.refresh();
      } catch {
        // 静默
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [hasUnread, router]);

  async function markAll() {
    setBusy(true);
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      notifyNotificationsChanged();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!hasUnread) return null;
  return (
    <Button variant="ghost" size="sm" onClick={markAll} disabled={busy}>
      全部已读
    </Button>
  );
}

/** 单条通知删除 */
export function NotificationDelete({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      aria-label="删除通知"
      className="font-numeric text-xs text-muted transition-colors hover:text-heat disabled:opacity-40"
      disabled={busy}
      onClick={async () => {
        if (!confirm('删除这条通知？')) return;
        setBusy(true);
        try {
          await api(`/api/notifications/${id}`, { method: 'DELETE' });
          notifyNotificationsChanged();
          router.refresh();
        } catch (e) {
          alert(e instanceof Error ? e.message : '删除失败');
        } finally {
          setBusy(false);
        }
      }}
    >
      ✕
    </button>
  );
}
