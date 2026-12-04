// 成就徽章：纯计算，不建表、不改 schema。
// 口径：徽章全部按「当前数据实时计算」，不落库；规则调整会重算历史（audit F4 已知取舍）。
// 统计来源：Match（FINISHED / WALKOVER）推算战绩与最长连胜，Booking / AnalysisTask / MeetupParticipant 用 count。
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';

/** 徽章计算所需的用户累计数据（纯函数 evaluateAchievements 的入参） */
export interface AchievementInput {
  played: number; // 完赛场次（FINISHED + WALKOVER）
  wins: number;
  losses: number;
  longestWinStreak: number; // 历史最长连胜（按完赛时间顺序）
  bookingCount: number; // 场地预约次数
  analysisDoneCount: number; // 已完成的视频分析任务数
  meetupJoinCount: number; // 约球参与次数
}

/** 连胜推算用的单场比赛视图：只需要双方队伍里的选手与胜方队伍 */
export interface StreakMatchInput {
  winnerTeamId: string | null;
  homeTeam: { id: string; player1Id: string | null; player2Id: string | null } | null;
  awayTeam: { id: string; player1Id: string | null; player2Id: string | null } | null;
}

export interface AchievementDef {
  code: string;
  name: string;
  icon: string;
  desc: string;
  /** 条件说明（未获得时展示在徽章墙上） */
  condition: string;
  check: (input: AchievementInput) => boolean;
}

/** 徽章定义表：新增徽章只需在这里加一条（code 稳定，便于后续落库迁移） */
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    code: 'first_win',
    name: '首胜',
    icon: '🎯',
    desc: '从 0 到 1，第一场胜利永远最难忘',
    condition: '累计获胜 1 场',
    check: (s) => s.wins >= 1,
  },
  {
    code: 'ten_matches',
    name: '十战',
    icon: '🔟',
    desc: '十场硬仗，说明你已经真正在路上了',
    condition: '累计完赛 10 场',
    check: (s) => s.played >= 10,
  },
  {
    code: 'streak_3',
    name: '三连胜',
    icon: '🔥',
    desc: '连赢三场，手感正在发烫',
    condition: '最长连胜达到 3 场',
    check: (s) => s.longestWinStreak >= 3,
  },
  {
    code: 'streak_5',
    name: '五连胜',
    icon: '⚡',
    desc: '五连胜，对手看到你的名字会紧张',
    condition: '最长连胜达到 5 场',
    check: (s) => s.longestWinStreak >= 5,
  },
  {
    code: 'booking_10',
    name: '常约场',
    icon: '📅',
    desc: '球场常客，管理员都认识你了',
    condition: '累计预约场地 10 次',
    check: (s) => s.bookingCount >= 10,
  },
  {
    code: 'analyst_3',
    name: '分析达人',
    icon: '🎬',
    desc: '用视频复盘，把技术细节讲清楚',
    condition: '完成 3 部视频分析',
    check: (s) => s.analysisDoneCount >= 3,
  },
  {
    code: 'meetup_5',
    name: '约球达人',
    icon: '🤝',
    desc: '约球达人，球友遍校园',
    condition: '参加约球 5 次',
    check: (s) => s.meetupJoinCount >= 5,
  },
];

export interface AchievementSummary {
  all: AchievementDef[];
  earnedCodes: string[];
  stats: AchievementInput;
}

/** 找出用户在某场比赛中所在的一侧（双打两人都算本队） */
function sideOfPlayer(match: StreakMatchInput, userId: string): 'home' | 'away' | null {
  const inTeam = (team: StreakMatchInput['homeTeam']) =>
    !!team && [team.player1Id, team.player2Id].includes(userId);
  if (inTeam(match.homeTeam)) return 'home';
  if (inTeam(match.awayTeam)) return 'away';
  return null;
}

/** 该用户是否赢下这场比赛（弃权场同样以 winnerTeamId 判定胜方） */
function wonByUser(match: StreakMatchInput, userId: string): boolean {
  const side = sideOfPlayer(match, userId);
  if (!side) return false;
  const myTeam = side === 'home' ? match.homeTeam : match.awayTeam;
  return !!myTeam && match.winnerTeamId === myTeam.id;
}

/**
 * 按传入顺序（调用方需按完赛时间升序）推算最长连胜。
 * - 双打：只要所在队伍获胜就为本人记一胜；
 * - 不含该用户的比赛不参与连胜（不计中断，防御性跳过）；
 * - 弃权（WALKOVER）以 winnerTeamId 为准计入连胜。
 */
export function longestWinStreak(matches: readonly StreakMatchInput[], userId: string): number {
  let best = 0;
  let current = 0;
  for (const match of matches) {
    if (sideOfPlayer(match, userId) === null) continue;
    if (wonByUser(match, userId)) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return best;
}

/** 纯函数：根据累计数据点亮徽章，便于单测（不触碰数据库） */
export function evaluateAchievements(input: AchievementInput): AchievementSummary {
  return {
    all: [...ACHIEVEMENTS],
    earnedCodes: ACHIEVEMENTS.filter((a) => a.check(input)).map((a) => a.code),
    stats: input,
  };
}

/**
 * 查询该用户数据并计算全部徽章。
 * 一次比赛查询 + 三个 count，无 N+1：比赛按 updatedAt 升序（完赛时间）用于连胜推算。
 */
export async function computeAchievements(userId: string): Promise<AchievementSummary> {
  const matchWhere: Prisma.MatchWhereInput = {
    status: { in: ['FINISHED', 'WALKOVER'] },
    OR: [
      { homeTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
      { awayTeam: { OR: [{ player1Id: userId }, { player2Id: userId }] } },
    ],
  };

  const [matches, bookingCount, analysisDoneCount, meetupJoinCount] = await Promise.all([
    db.match.findMany({
      where: matchWhere,
      select: {
        winnerTeamId: true,
        homeTeam: { select: { id: true, player1Id: true, player2Id: true } },
        awayTeam: { select: { id: true, player1Id: true, player2Id: true } },
      },
      orderBy: [{ updatedAt: 'asc' }, { createdAt: 'asc' }],
    }),
    db.booking.count({ where: { userId } }),
    db.analysisTask.count({ where: { userId, status: 'DONE' } }),
    db.meetupParticipant.count({ where: { userId } }),
  ]);

  // 有胜方 = 胜；无胜方（异常数据）计入负场，与「已完赛即已分胜负」的常规口径一致
  let wins = 0;
  for (const match of matches) {
    if (wonByUser(match, userId)) wins += 1;
  }

  const stats: AchievementInput = {
    played: matches.length,
    wins,
    losses: matches.length - wins,
    longestWinStreak: longestWinStreak(matches, userId),
    bookingCount,
    analysisDoneCount,
    meetupJoinCount,
  };
  return evaluateAchievements(stats);
}
