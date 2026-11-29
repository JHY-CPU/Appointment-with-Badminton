// 站内通知：事件即时创建 + 读取时扫描（提醒类），dedupeKey 防重复
import { db } from '@/lib/db';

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
  | 'DM_NEW';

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
 * - 即将上场：正在进行赛事中，用户队伍 READY 的场次
 */
export async function scanNotifications(userId: string): Promise<void> {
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

  // 2. 即将上场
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
    take: 10,
  });
  for (const m of matches) {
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

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
