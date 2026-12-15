// 站内通知：事件即时创建 + 读取时扫描（提醒类），dedupeKey 防重复
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

export type NotifyType =
  | 'BOOKING_SUCCESS'
  | 'BOOKING_REMINDER'
  | 'REG_REVIEWED'
  | 'MATCH_READY'
  | 'POST_REPLIED'
  | 'MEETUP_JOINED'
  | 'WAITLIST_FULFILLED'
  | 'RECURRING_REVIEWED'
  | 'FRIEND_REQUEST'
  | 'FRIEND_ACCEPTED'
  | 'DM_NEW'
  | 'MEETUP_CANCELLED'
  | 'FORUM_REPORTED';

const pad = (n: number) => String(n).padStart(2, '0');

/** 创建通知（dedupeKey 冲突时静默跳过） */
export async function notify(params: {
  userId: string;
  type: NotifyType;
  title: string;
  body?: string;
  link?: string;
  dedupeKey?: string;
}): Promise<void> {
  const { userId, type, title, body = '', link = '', dedupeKey = null } = params;
  try {
    await db.notification.create({
      data: { userId, type, title, body, link, dedupeKey },
    });
  } catch {
    // 唯一约束冲突（已通知过）→ 忽略
  }
}

/** 预约成功通知 */
export async function notifyBookingSuccess(booking: {
  id: string;
  userId: string;
  venueName: string;
  courtNo: number;
  date: string;
  startHour: number;
  endHour: number;
}) {
  await notify({
    userId: booking.userId,
    type: 'BOOKING_SUCCESS',
    title: '场地预约成功',
    body: `${booking.venueName} ${booking.courtNo} 号场 ${booking.date} ${pad(booking.startHour)}:00-${pad(booking.endHour)}:00`,
    link: '/bookings',
  });
}

/** 报名审核结果通知 */
export async function notifyRegistrationReview(registration: {
  userId: string;
  tournamentId: string;
  tournamentName: string;
  approved: boolean;
}) {
  await notify({
    userId: registration.userId,
    type: 'REG_REVIEWED',
    title: registration.approved ? '报名已通过' : '报名被移除',
    body: `赛事「${registration.tournamentName}」的报名${registration.approved ? '已通过审核' : '被组织者移除'}`,
    link: `/tournaments/${registration.tournamentId}`,
    dedupeKey: `reg-review-${registration.tournamentId}-${registration.userId}-${registration.approved ? 'y' : 'n'}`,
  });
}

/** 帖子被回复通知（通知楼主） */
export async function notifyPostReplied(params: {
  postAuthorId: string;
  replierName: string;
  postId: string;
  postTitle: string;
}) {
  await notify({
    userId: params.postAuthorId,
    type: 'POST_REPLIED',
    title: '你的帖子有新回复',
    body: `${params.replierName} 回复了「${params.postTitle}」`,
    link: `/forum/${params.postId}`,
    dedupeKey: `post-reply-${params.postId}-${Date.now()}`,
  });
}

/** 有人加入约球通知（通知发起人） */
export async function notifyMeetupJoined(params: {
  hostId: string;
  userName: string;
  meetupId: string;
  date: string;
  startHour: number;
}) {
  await notify({
    userId: params.hostId,
    type: 'MEETUP_JOINED',
    title: '有人加入你的约球',
    body: `${params.userName} 加入了 ${params.date} ${pad(params.startHour)}:00 的约球`,
    link: `/meetups/${params.meetupId}`,
    dedupeKey: `meetup-join-${params.meetupId}-${params.userName}-${Date.now()}`,
  });
}

/**
 * 读取时扫描：
 * - 预约提醒：1 小时内即将开始的预约
 * - 即将上场：正在进行赛事中，用户队伍在「当前轮次」已就绪的场次
 */
export async function scanNotifications(userId: string): Promise<void> {
  // 扫描要查预约、比赛等多张表，而铃铛红点每 30 秒就会调一次：同一用户一分钟内最多真正扫描一次
  if (!rateLimit(`notify-scan:${userId}`, 1, 60 * 1000)) return;
  const now = Date.now();
  const in60min = now + 60 * 60 * 1000;

  // 1. 预约提醒
  const bookings = await db.booking.findMany({
    where: { userId, date: todayStr() },
    include: { venue: { select: { name: true } } },
  });
  for (const b of bookings) {
    const start = new Date(`${b.date}T${pad(b.startHour)}:00:00`).getTime();
    if (start > now && start <= in60min) {
      await notify({
        userId,
        type: 'BOOKING_REMINDER',
        title: '场地预约即将开始',
        body: `${b.venue.name} ${b.courtNo} 号场 ${pad(b.startHour)}:00 开打，别忘带球拍！`,
        link: '/venues',
        dedupeKey: `booking-remind-${b.id}`,
      });
    }
  }

  // 2. 即将上场：只提醒「当前轮次」的场次——即该赛事最早还有比赛没打完的那一轮。
  //    所有 READY 场次都提醒的话，赛程一生成、或前一轮一结束，就会一次弹出好几条。
  const matches = await db.match.findMany({
    where: {
      status: 'READY',
      tournament: { status: 'IN_PROGRESS' },
      OR: [
        { homeTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
        { awayTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
      ],
    },
    include: {
      tournament: { select: { name: true } },
      homeTeam: { select: { name: true } },
      awayTeam: { select: { name: true } },
    },
  });
  if (matches.length > 0) {
    const ongoing = await db.match.findMany({
      where: {
        tournamentId: { in: [...new Set(matches.map((m) => m.tournamentId))] },
        status: { in: ['READY', 'IN_PROGRESS'] },
      },
      select: { tournamentId: true, round: true },
    });
    const currentRound = new Map<string, number>();
    for (const m of ongoing) {
      currentRound.set(m.tournamentId, Math.min(currentRound.get(m.tournamentId) ?? Infinity, m.round));
    }
    for (const m of matches) {
      if (m.round !== currentRound.get(m.tournamentId)) continue;
      await notify({
        userId,
        type: 'MATCH_READY',
        title: '即将上场',
        body: `赛事「${m.tournament.name}」：${m.homeTeam?.name ?? '待定'} vs ${m.awayTeam?.name ?? '待定'} 已就绪`,
        link: `/tournaments/${m.tournamentId}`,
        dedupeKey: `match-ready-${m.id}-${userId}`,
      });
    }
  }
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
