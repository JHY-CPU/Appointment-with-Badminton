// 学期报告：个人打球数据总结（春季学期 3-7 月，秋季学期 8 月-次年 2 月）
import { db } from '@/lib/db';
import { isFutureSlot, toDateStr } from '@/lib/booking';
import { meetupEnded } from '@/lib/meetup';

export interface SemesterReport {
  semesterLabel: string;
  startDate: string;
  userName: string;
  matches: { wins: number; losses: number; played: number; winRate: number };
  monthly: { label: string; played: number; wins: number }[];
  bookings: { count: number; hours: number };
  meetups: number;
  analysis: { count: number; rallies: number; hits: number };
  posts: number;
}

export function semesterStart(now = new Date()): Date {
  const m = now.getMonth() + 1; // 1-12
  if (m >= 3 && m <= 7) return new Date(now.getFullYear(), 2, 1); // 春季：3 月 1 日
  if (m >= 8) return new Date(now.getFullYear(), 7, 1); // 秋季：今年 8 月 1 日
  // 1、2 月是寒假，仍属于上一年的秋季学期。
  // 以前 2 月被算成「今年春季学期」，起点是还没到的 3 月 1 日；8 月的起点则是还没到的 9 月 1 日——
  // 这两个月里学期报告都是空的。现在任何月份的学期起点都不晚于当前时间。
  return new Date(now.getFullYear() - 1, 7, 1);
}

export function semesterLabel(now = new Date()): string {
  const m = now.getMonth() + 1;
  if (m >= 3 && m <= 7) return `${now.getFullYear()} 春季学期`;
  if (m >= 8) return `${now.getFullYear()} 秋季学期`;
  return `${now.getFullYear() - 1} 秋季学期`;
}

export async function computeSemesterReport(userId: string): Promise<SemesterReport | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!user) return null;

  const start = semesterStart(now());
  const since = { gte: start };

  // 比赛战绩
  const matches = await db.match.findMany({
    where: {
      status: { in: ['FINISHED', 'WALKOVER'] },
      updatedAt: since,
      OR: [
        { homeTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
        { awayTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
      ],
    },
    include: {
      homeTeam: { select: { id: true, player1Id: true, player2Id: true } },
      awayTeam: { select: { id: true, player1Id: true, player2Id: true } },
    },
  });
  let wins = 0;
  for (const m of matches) {
    const myTeam = m.homeTeam && [m.homeTeam.player1Id, m.homeTeam.player2Id].includes(userId)
      ? m.homeTeam
      : m.awayTeam;
    if (m.winnerTeamId === myTeam?.id) wins += 1;
  }
  const played = matches.length;

  // 月度走势：按完赛月份聚合（用年月时间键排序，跨年学期正确）
  const monthlyMap = new Map<number, { year: number; month: number; played: number; wins: number }>();
  for (const m of matches) {
    const d = m.updatedAt;
    const key = d.getFullYear() * 12 + d.getMonth();
    const row = monthlyMap.get(key) ?? { year: d.getFullYear(), month: d.getMonth() + 1, played: 0, wins: 0 };
    row.played += 1;
    const myTeam = m.homeTeam && [m.homeTeam.player1Id, m.homeTeam.player2Id].includes(userId)
      ? m.homeTeam
      : m.awayTeam;
    if (m.winnerTeamId === myTeam?.id) row.wins += 1;
    monthlyMap.set(key, row);
  }
  const monthly = [...monthlyMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => ({ label: `${v.month}月`, played: v.played, wins: v.wins }));

  // 预约与约球：只统计本学期内「已经打完」的，按活动发生的日期算，而不是按下单/报名的时间算。
  // 以前按创建时间筛，还没到未来的预约和约球也会被算进学期总结里
  const startStr = toDateStr(start);
  const bookings = (await db.booking.findMany({ where: { userId, date: { gte: startStr } } })).filter(
    (b) => !isFutureSlot(b.date, b.endHour),
  );
  const bookingHours = bookings.reduce((s, b) => s + (b.endHour - b.startHour), 0);

  const meetups = (
    await db.meetupParticipant.findMany({
      where: { userId, meetup: { date: { gte: startStr } } },
      include: { meetup: { select: { date: true, endHour: true } } },
    })
  ).filter((p) => meetupEnded(p.meetup.date, p.meetup.endHour)).length;

  // 视频分析
  const tasks = await db.analysisTask.findMany({ where: { userId, status: 'DONE', createdAt: since } });
  let rallies = 0;
  let hits = 0;
  for (const t of tasks) {
    try {
      const r = JSON.parse(t.result) as { rallyCount?: number; totalHits?: number };
      rallies += r.rallyCount ?? 0;
      hits += r.totalHits ?? 0;
    } catch {
      // 忽略
    }
  }

  // 社区发帖
  const posts = await db.post.count({ where: { authorId: userId, createdAt: since } });

  return {
    semesterLabel: semesterLabel(now()),
    startDate: start.toISOString(),
    userName: user.name,
    matches: {
      wins,
      losses: played - wins,
      played,
      winRate: played > 0 ? Math.round((wins / played) * 100) : 0,
    },
    bookings: { count: bookings.length, hours: bookingHours },
    monthly,
    meetups,
    analysis: { count: tasks.length, rallies, hits },
    posts,
  };
}

function now(): Date {
  return new Date();
}
