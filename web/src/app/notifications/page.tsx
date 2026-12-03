import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { scanNotifications } from '@/lib/notify';
import { Empty, SectionHeader } from '@/components/ui';
import { NotificationActions, NotificationDelete } from './notification-actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;

const TYPE_META: Record<string, { icon: string; color: string }> = {
  BOOKING_SUCCESS: { icon: '🏟️', color: 'text-volt' },
  BOOKING_REMINDER: { icon: '⏰', color: 'text-amber-300' },
  REG_REVIEWED: { icon: '📝', color: 'text-flash' },
  MATCH_READY: { icon: '🏸', color: 'text-heat' },
  POST_REPLIED: { icon: '💬', color: 'text-flash' },
  MEETUP_JOINED: { icon: '🤝', color: 'text-volt' },
  WAITLIST_FULFILLED: { icon: '🎉', color: 'text-volt' },
  RECURRING_REVIEWED: { icon: '📅', color: 'text-flash' },
  FRIEND_REQUEST: { icon: '👋', color: 'text-flash' },
  FRIEND_ACCEPTED: { icon: '🤝', color: 'text-volt' },
  DM_NEW: { icon: '💌', color: 'text-flash' },
};

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <p className="py-24 text-center text-sm text-slate-500">
        <Link href="/login" className="font-bold text-volt hover:underline">
          登录
        </Link>
        后查看通知
      </p>
    );
  }

  const pageParam = Number((await searchParams).page ?? 1);
  const page = Math.max(1, Number.isFinite(pageParam) ? pageParam : 1);

  await scanNotifications(user.id);

  const total = await db.notification.count({ where: { userId: user.id } });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const notifications = await db.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const unread = await db.notification.count({ where: { userId: user.id, read: false } });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SectionHeader
        en="Notifications"
        zh={`通知中心${unread > 0 ? `（${unread} 未读）` : ''}`}
        right={notifications.length > 0 ? <NotificationActions hasUnread={unread > 0} /> : undefined}
      />

      {notifications.length === 0 ? (
        <Empty>暂无通知——预约场地、参加约球、报名赛事的通知都会出现在这里</Empty>
      ) : (
        <div className="space-y-1.5">
          {notifications.map((n) => {
            const meta = TYPE_META[n.type] ?? { icon: '📣', color: 'text-slate-300' };
            const content = (
              <>
                <span className="text-lg">{meta.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-bold ${meta.color}`}>{n.title}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{n.body}</p>
                  <p className="mt-1 font-mono text-[10px] text-slate-600">
                    {n.createdAt.toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </>
            );
            return (
              <div
                key={n.id}
                className={`flex items-start gap-3 border px-4 py-3 transition-colors ${
                  n.read ? 'border-edge bg-panel' : 'border-volt/40 bg-volt/[0.06]'
                } ${n.link ? 'hover:border-volt/60' : ''}`}
              >
                {/* 主内容整行可跳转；删除按钮独立在操作区，避免 <a> 内嵌 <button> */}
                {n.link ? (
                  <Link href={n.link} className="flex min-w-0 flex-1 items-start gap-3">
                    {content}
                  </Link>
                ) : (
                  <div className="flex min-w-0 flex-1 items-start gap-3">{content}</div>
                )}
                <span className="flex shrink-0 items-center gap-2">
                  {!n.read && <span className="h-2 w-2 shrink-0 rounded-full bg-heat" />}
                  <NotificationDelete id={n.id} />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 font-mono text-xs text-slate-500">
          {current > 1 && (
            <Link href={`/notifications?page=${current - 1}`} className="text-flash hover:underline">
              ← 上一页
            </Link>
          )}
          <span>
            {current} / {totalPages}
          </span>
          {current < totalPages && (
            <Link href={`/notifications?page=${current + 1}`} className="text-flash hover:underline">
              下一页 →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
