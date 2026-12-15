// 赛事数据装配：一次性加载赛事全部数据并序列化为 UI 友好的 DTO
import type { Prisma, Tournament } from '@prisma/client';
import { db } from '@/lib/db';
import { getRules } from '@/lib/scoring/rules';
import { parseScoreLog, replayMatch, type MatchSnapshot, type Side } from '@/lib/scoring/engine';
import { walkoverGames } from '@/lib/scoring/walkover';
import { computeStandings, type StandingRow } from '@/lib/scheduling/standings';

export interface GameDTO {
  a: number;
  b: number;
  winner: Side;
}

export interface MatchDTO {
  id: string;
  round: number;
  matchIndex: number;
  stage: string;
  groupId: string | null;
  groupName: string | null;
  status: string;
  courtNo: number | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeName: string;
  awayName: string;
  winnerTeamId: string | null;
  nextMatchId: string | null;
  nextMatchSlot: string | null;
  updatedAt: string;
  score: MatchSnapshot;
}

export interface TeamDTO {
  id: string;
  name: string;
  seed: number;
  seedScore: number;
  groupId: string | null;
  players: string[];
  /** 队员用户 id（单人队伍没有 player2）：排阵回填、按参赛人筛选比赛用 */
  player1Id: string | null;
  player2Id: string | null;
}

export interface RegistrationDTO {
  id: string;
  userId: string;
  name: string;
  studentId: string | null;
  status: string;
  seedScore: number;
  teamId: string | null;
  teamName: string | null;
  partnerStudentId: string | null;
  side: number | null;
}

export interface GroupStandingsDTO {
  groupId: string | null;
  name: string;
  rows: (StandingRow & { teamName: string })[];
}

/** 赛事公告（置顶优先、最新在前） */
export interface AnnouncementDTO {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  authorName: string;
}

export interface TournamentBundle {
  tournament: {
    id: string;
    name: string;
    description: string;
    type: string;
    format: string;
    rulesId: string;
    venue: string;
    courtCount: number;
    maxPlayers: number;
    groupCount: number;
    advancePerGroup: number;
    teamAName: string;
    teamBName: string;
    status: string;
    startDate: string | null;
    registrationDeadline: string | null;
    organizerId: string;
    organizerName: string;
    createdAt: string;
  };
  registrations: RegistrationDTO[];
  /** 有效报名总数（含待审核）：公开页面只展示已通过的名单，人数仍按全部有效报名统计 */
  registrationCount: number;
  teams: TeamDTO[];
  groups: { id: string; name: string }[];
  matches: MatchDTO[];
  standings: GroupStandingsDTO[];
  announcements: AnnouncementDTO[];
  /** 当前访问者与赛事的关系（仅传入 viewerId 时存在） */
  viewer?: { id: string; registered: boolean; teamIds: string[] };
}

export const matchInclude = {
  homeTeam: { select: { id: true, name: true } },
  awayTeam: { select: { id: true, name: true } },
  group: { select: { id: true, name: true } },
} satisfies Prisma.MatchInclude;

type MatchRow = Prisma.MatchGetPayload<{ include: typeof matchInclude }>;

export function toMatchDTO(m: MatchRow, rulesId: string): MatchDTO {
  const rules = getRules(rulesId);
  const snap = replayMatch(parseScoreLog(m.scoreLog), rules);
  return {
    id: m.id,
    round: m.round,
    matchIndex: m.matchIndex,
    stage: m.stage,
    groupId: m.groupId,
    groupName: m.group?.name ?? null,
    status: m.status,
    courtNo: m.courtNo,
    homeTeamId: m.homeTeamId,
    awayTeamId: m.awayTeamId,
    homeName: m.homeTeam?.name ?? '待定',
    awayName: m.awayTeam?.name ?? '待定',
    winnerTeamId: m.winnerTeamId,
    nextMatchId: m.nextMatchId,
    nextMatchSlot: m.nextMatchSlot,
    updatedAt: m.updatedAt.toISOString(),
    score: {
      games: snap.games,
      current: snap.current,
      gamesWon: snap.gamesWon,
      finished: snap.finished,
      winner: snap.winner,
      intervalDue: snap.intervalDue,
    },
  };
}

/** 赛事基础信息；organizerName 单独传，因为比分墙的精简查询不带组织者关联 */
function toTournamentDTO(t: Tournament, organizerName: string): TournamentBundle['tournament'] {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    type: t.type,
    format: t.format,
    rulesId: t.rulesId,
    venue: t.venue,
    courtCount: t.courtCount,
    maxPlayers: t.maxPlayers,
    groupCount: t.groupCount,
    advancePerGroup: t.advancePerGroup,
    teamAName: t.teamAName,
    teamBName: t.teamBName,
    status: t.status,
    startDate: t.startDate?.toISOString() ?? null,
    registrationDeadline: t.registrationDeadline?.toISOString() ?? null,
    organizerId: t.organizerId,
    organizerName,
    createdAt: t.createdAt.toISOString(),
  };
}

export function computeGroupStandings(
  format: string,
  groups: { id: string; name: string; teams: { id: string; seed: number; name: string }[] }[],
  matches: MatchRow[],
  rulesId: string,
): GroupStandingsDTO[] {
  if (format === 'KNOCKOUT' || format === 'TEAM') return [];
  const rules = getRules(rulesId);

  if (groups.length > 0) {
    return groups.map((g) => {
      const gTeams = [...g.teams].sort((a, b) => a.seed - b.seed);
      const rows = computeStandings({
        teamIds: gTeams.map((tm) => tm.id),
        matches: matches
          .filter((m) => m.groupId === g.id && (m.status === 'FINISHED' || m.status === 'WALKOVER'))
          .map((m) => ({
            homeTeamId: m.homeTeamId as string,
            awayTeamId: m.awayTeamId as string,
            winnerTeamId: m.winnerTeamId,
            status: m.status,
            games:
              m.status === 'WALKOVER' && m.winnerTeamId
                ? walkoverGames(rules, m.winnerTeamId === m.homeTeamId)
                : replayMatch(parseScoreLog(m.scoreLog), rules).games,
          })),
      });
      return {
        groupId: g.id,
        name: g.name,
        rows: rows.map((row) => ({
          ...row,
          teamName: gTeams.find((tm) => tm.id === row.teamId)?.name ?? '未知队伍',
        })),
      };
    });
  }

  // 无分组的单循环
  const teamMap = new Map<string, string>();
  for (const m of matches) {
    if (m.homeTeam) teamMap.set(m.homeTeam.id, m.homeTeam.name);
    if (m.awayTeam) teamMap.set(m.awayTeam.id, m.awayTeam.name);
  }
  const teamIds = [...teamMap.keys()];
  if (teamIds.length === 0) return [];
  const rows = computeStandings({
    teamIds,
    matches: matches
      .filter((m) => (m.status === 'FINISHED' || m.status === 'WALKOVER') && m.homeTeamId && m.awayTeamId)
      .map((m) => ({
        homeTeamId: m.homeTeamId as string,
        awayTeamId: m.awayTeamId as string,
        winnerTeamId: m.winnerTeamId,
        status: m.status,
        games:
          m.status === 'WALKOVER' && m.winnerTeamId
            ? walkoverGames(rules, m.winnerTeamId === m.homeTeamId)
            : replayMatch(parseScoreLog(m.scoreLog), rules).games,
      })),
  });
  return [
    {
      groupId: null,
      name: '排名',
      rows: rows.map((row) => ({ ...row, teamName: teamMap.get(row.teamId) ?? '未知队伍' })),
    },
  ];
}

export interface LoadTournamentBundleOptions {
  /** 是否返回学号等敏感信息（仅组织者/管理员需要时开启，默认脱敏）；同时返回全部报名 */
  includeStudentIds?: boolean;
  /** 当前访问者；未登录传 null。默认只返回已通过的报名和访问者自己的报名 */
  viewerId?: string | null;
  /** 是否返回全部报名（含待审核/已撤销），仅组织者/管理员开启 */
  fullRegistrations?: boolean;
}

/**
 * 加载赛事完整数据。
 * 默认对学号脱敏（studentId / partnerStudentId 置 null），只有组织者/管理员
 * 明确需要时才传 includeStudentIds: true，避免公开页面/接口泄露隐私。
 * 报名名单同理：待审核的报名只对组织者可见，公开访问只返回已通过的报名
 * （外加访问者自己的报名，用于显示「我的报名」状态）。
 */
export async function loadTournamentBundle(
  id: string,
  opts: LoadTournamentBundleOptions = {},
): Promise<TournamentBundle | null> {
  const includeStudentIds = opts.includeStudentIds === true;
  const t = await db.tournament.findUnique({
    where: { id },
    include: {
      organizer: { select: { id: true, name: true } },
      registrations: {
        include: { user: { select: { id: true, name: true, studentId: true } } },
        orderBy: { createdAt: 'asc' as const },
      },
      teams: {
        include: {
          player1: { select: { id: true, name: true } },
          player2: { select: { id: true, name: true } },
        },
        orderBy: { seed: 'asc' as const },
      },
      groups: { orderBy: { name: 'asc' as const } },
      matches: {
        include: matchInclude,
        orderBy: [{ round: 'asc' as const }, { matchIndex: 'asc' as const }],
      },
      announcements: {
        include: { author: { select: { name: true } } },
        orderBy: [{ pinned: 'desc' as const }, { createdAt: 'desc' as const }],
        take: 20,
      },
    },
  });
  if (!t) return null;

  const showAll = includeStudentIds || opts.fullRegistrations === true;
  const viewerId = opts.viewerId ?? null;
  // 公开访问：只暴露已通过的报名；访问者自己的报名保留，用于显示审核状态
  const visibleRegistrations = showAll
    ? t.registrations
    : t.registrations.filter((r) => r.status === 'APPROVED' || r.userId === viewerId);
  const registrationCount = t.registrations.filter((r) => r.status !== 'WITHDRAWN').length;

  const registrations: RegistrationDTO[] = visibleRegistrations.map((r) => ({
    id: r.id,
    userId: r.userId,
    name: r.user.name,
    studentId: includeStudentIds ? r.user.studentId : null,
    status: r.status,
    seedScore: r.seedScore,
    teamId: r.teamId,
    teamName: t.teams.find((tm) => tm.id === r.teamId)?.name ?? null,
    partnerStudentId: includeStudentIds ? r.partnerStudentId : null,
    side: r.side,
  }));

  const teams: TeamDTO[] = t.teams.map((tm) => ({
    id: tm.id,
    name: tm.name,
    seed: tm.seed,
    seedScore: tm.seedScore,
    groupId: tm.groupId,
    players: [tm.player1?.name, tm.player2?.name].filter((n): n is string => Boolean(n)),
    player1Id: tm.player1Id,
    player2Id: tm.player2Id,
  }));

  const viewer = viewerId
    ? {
        id: viewerId,
        registered: visibleRegistrations.some((r) => r.userId === viewerId),
        teamIds: t.teams
          .filter((tm) => tm.player1Id === viewerId || tm.player2Id === viewerId)
          .map((tm) => tm.id),
      }
    : undefined;

  const matches = t.matches.map((m) => toMatchDTO(m, t.rulesId));

  const standings = computeGroupStandings(
    t.format,
    t.groups.map((g) => ({ id: g.id, name: g.name, teams: t.teams.filter((tm) => tm.groupId === g.id) })),
    t.matches,
    t.rulesId,
  );

  const announcements: AnnouncementDTO[] = t.announcements.map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    pinned: a.pinned,
    createdAt: a.createdAt.toISOString(),
    authorName: a.author.name,
  }));

  return {
    tournament: toTournamentDTO(t, t.organizer.name),
    registrations,
    registrationCount,
    teams,
    ...(viewer ? { viewer } : {}),
    groups: t.groups.map((g) => ({ id: g.id, name: g.name })),
    matches,
    standings,
    announcements,
  };
}

/** 比分墙用的精简数据：不含报名名单、公告 */
export interface LiveBundle {
  tournament: TournamentBundle['tournament'];
  matches: MatchDTO[];
  standings: GroupStandingsDTO[];
}

/**
 * 比分墙数据。这个接口每 5 秒被每位观众轮询一次，只查询比赛与分组
 * （不加载报名名单、公告），减轻数据库与序列化开销。
 */
export async function loadLiveBundle(id: string): Promise<LiveBundle | null> {
  const t = await db.tournament.findUnique({
    where: { id },
    include: {
      groups: {
        include: { teams: { select: { id: true, seed: true, name: true } } },
        orderBy: { name: 'asc' as const },
      },
      matches: {
        include: matchInclude,
        orderBy: [{ round: 'asc' as const }, { matchIndex: 'asc' as const }],
      },
    },
  });
  if (!t) return null;
  return {
    tournament: toTournamentDTO(t, ''),
    matches: t.matches.map((m) => toMatchDTO(m, t.rulesId)),
    standings: computeGroupStandings(
      t.format,
      t.groups.map((g) => ({ id: g.id, name: g.name, teams: g.teams })),
      t.matches,
      t.rulesId,
    ),
  };
}
