// 赛程生成服务：循环赛 / 淘汰赛 / 小组赛+淘汰赛
import type { Prisma, Team } from '@prisma/client';
import { db } from '@/lib/db';
import { roundRobinRounds, interleaveGroupRounds, type Pairing } from '@/lib/scheduling/roundRobin';
import { buildBracket, type Bracket } from '@/lib/scheduling/knockout';
import { snakeGroups, qualifierSeedOrder } from '@/lib/scheduling/grouping';
import { assignCourtsByIndices } from '@/lib/scheduling/schedule';
import { computeStandings } from '@/lib/scheduling/standings';
import { getRules } from '@/lib/scoring/rules';
import { parseScoreLog, replayMatch } from '@/lib/scoring/engine';
import { walkoverGames } from '@/lib/scoring/walkover';

type Tx = Prisma.TransactionClient;

export class GenerateError extends Error {}

export interface GenerateResult {
  warnings: string[];
  matchCount: number;
}

const GENERABLE_STATUSES = ['REGISTRATION', 'GROUPING', 'SCHEDULED'];

function seededTeams(teams: Team[]): Team[] {
  // seedScore 高者靠前；同分按 id 稳定排序
  return [...teams].sort(
    (a, b) => b.seedScore - a.seedScore || (a.id < b.id ? -1 : 1),
  );
}

async function clearDraw(tx: Tx, tournamentId: string, knockoutOnly: boolean) {
  await tx.match.deleteMany({
    where: knockoutOnly ? { tournamentId, stage: 'KNOCKOUT' } : { tournamentId },
  });
  if (!knockoutOnly) {
    await tx.team.updateMany({ where: { tournamentId }, data: { groupId: null } });
    await tx.group.deleteMany({ where: { tournamentId } });
  }
}

interface MaterializeArgs {
  tx: Tx;
  tournamentId: string;
  bracket: Bracket;
  /** 种子 s（1-based）→ 队伍；null/undefined = 轮空 */
  teamsBySeed: (Team | null)[];
  /** 1-based 全局轮次起点 */
  startRound: number;
  courtCount: number;
}

/**
 * 物化淘汰赛对阵表：创建比赛、接线晋级关系、处理轮空晋级、分配场地。
 * 首轮双方确定 → READY；后续轮双方齐 → READY（含轮空喂入后）。
 */
async function materializeKnockout(args: MaterializeArgs): Promise<number> {
  const { tx, tournamentId, bracket, teamsBySeed, startRound, courtCount } = args;
  const teamOfSeed = (seed: number): Team | null => teamsBySeed[seed - 1] ?? null;

  const createdIds = new Map<string, string>(); // `${round}-${index}` → matchId
  // bracket round → 该轮实际创建的比赛在 bracket 内的原始 index（首轮轮空场次不创建，序号会跳号）
  const createdIndicesByRound = new Map<number, number[]>();
  const recordCreated = (round: number, index: number) => {
    const arr = createdIndicesByRound.get(round) ?? [];
    arr.push(index);
    createdIndicesByRound.set(round, arr);
  };
  interface Feed {
    round: number;
    index: number;
    slot: 'HOME' | 'AWAY';
    teamId: string;
  }
  const feeds: Feed[] = [];

  // 首轮：真实对阵创建，轮空直接晋级
  for (const m of bracket.rounds[0]) {
    const home = m.home.type === 'seed' ? teamOfSeed(m.home.seed) : null;
    const away = m.away.type === 'seed' ? teamOfSeed(m.away.seed) : null;
    if (!home && !away) throw new GenerateError('对阵表异常：出现双轮空场次，请检查出线设置');
    if (!home || !away) {
      const winner = (home ?? away) as Team;
      feeds.push({
        round: m.round + 1,
        index: Math.floor(m.index / 2),
        slot: m.index % 2 === 0 ? 'HOME' : 'AWAY',
        teamId: winner.id,
      });
      continue;
    }
    const created = await tx.match.create({
      data: {
        tournamentId,
        round: startRound,
        matchIndex: m.index,
        stage: 'KNOCKOUT',
        homeTeamId: home.id,
        awayTeamId: away.id,
        status: 'READY',
      },
    });
    createdIds.set(`${m.round}-${m.index}`, created.id);
    recordCreated(m.round, m.index);
  }

  // 后续轮全部创建（PENDING，等待前序胜者喂入）
  for (let r = 1; r < bracket.rounds.length; r++) {
    for (const m of bracket.rounds[r]) {
      const created = await tx.match.create({
        data: {
          tournamentId,
          round: startRound + r,
          matchIndex: m.index,
          stage: 'KNOCKOUT',
          status: 'PENDING',
        },
      });
      createdIds.set(`${m.round}-${m.index}`, created.id);
      recordCreated(m.round, m.index);
    }
  }

  // 接线晋级关系
  for (const [key, id] of createdIds) {
    const [rStr, iStr] = key.split('-');
    const r = Number(rStr);
    const i = Number(iStr);
    const nextId = createdIds.get(`${r + 1}-${Math.floor(i / 2)}`);
    if (nextId) {
      await tx.match.update({
        where: { id },
        data: { nextMatchId: nextId, nextMatchSlot: i % 2 === 0 ? 'HOME' : 'AWAY' },
      });
    }
  }

  // 应用轮空晋级
  for (const f of feeds) {
    const nextId = createdIds.get(`${f.round}-${f.index}`);
    if (!nextId) continue;
    await tx.match.update({
      where: { id: nextId },
      data: f.slot === 'HOME' ? { homeTeamId: f.teamId } : { awayTeamId: f.teamId },
    });
  }
  // 双方确定的比赛 → READY
  for (const [, id] of createdIds) {
    const m = await tx.match.findUnique({ where: { id } });
    if (m && m.status === 'PENDING' && m.homeTeamId && m.awayTeamId) {
      await tx.match.update({ where: { id }, data: { status: 'READY' } });
    }
  }

  // 按轮分配场地：首轮轮空场次没有创建比赛，bracket index 会跳号（如 6 人赛为 [1,3]），
  // 必须用「bracket round/index → created match id」显式映射逐场分配，不能按压缩序号查找。
  const roundIndices = bracket.rounds.map((_, r) => createdIndicesByRound.get(r) ?? []);
  for (const a of assignCourtsByIndices(roundIndices, courtCount)) {
    const id = createdIds.get(`${a.round - 1}-${a.matchIndex}`);
    if (id) await tx.match.update({ where: { id }, data: { courtNo: a.courtNo } });
  }

  return createdIds.size;
}

/** 生成主赛程。ROUND_ROBIN / KNOCKOUT 一次生成完整赛程；GROUP_KNOCKOUT 生成小组赛部分。 */
export async function generateSchedule(tournamentId: string): Promise<GenerateResult> {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    include: { teams: true },
  });
  if (!t) throw new GenerateError('赛事不存在');
  if (!GENERABLE_STATUSES.includes(t.status)) {
    throw new GenerateError('当前状态不允许生成赛程');
  }

  const warnings: string[] = [];

  // 从已审核的报名构建参赛队伍（幂等：已入队的直接复用）
  const approved = await db.registration.findMany({
    where: { tournamentId, status: 'APPROVED' },
    include: { user: { select: { name: true } }, team: true },
  });
  let teams: Team[];
  if (t.type === 'SINGLES') {
    teams = [];
    for (const reg of approved) {
      if (reg.team) {
        // 同步组织者后来调整的水平分
        if (reg.team.seedScore !== reg.seedScore) {
          await db.team.update({
            where: { id: reg.team.id },
            data: { seedScore: reg.seedScore },
          });
          reg.team.seedScore = reg.seedScore;
        }
        teams.push(reg.team);
        continue;
      }
      const team = await db.team.create({
        data: {
          tournamentId,
          name: reg.user.name,
          player1Id: reg.userId,
          seedScore: reg.seedScore,
        },
      });
      await db.registration.update({ where: { id: reg.id }, data: { teamId: team.id } });
      teams.push(team);
    }
  } else {
    const byId = new Map<string, Team>();
    let unpaired = 0;
    for (const reg of approved) {
      if (reg.team) byId.set(reg.team.id, reg.team);
      else unpaired += 1;
    }
    teams = [...byId.values()];
    if (unpaired > 0) {
      warnings.push(`${unpaired} 名选手尚未完成双打配对，未进入赛程`);
    }
  }

  teams = seededTeams(teams);
  if (teams.length < 2) throw new GenerateError('有效参赛队伍不足（至少 2 支）');
  const withSeed = teams.map((team, i) => ({ ...team, seedNo: i + 1 }));

  let matchCount = 0;

  await db.$transaction(async (tx) => {
    await clearDraw(tx, tournamentId, false);
    for (const tm of withSeed) {
      await tx.team.update({ where: { id: tm.id }, data: { seed: tm.seedNo } });
    }

    if (t.format === 'ROUND_ROBIN') {
      const rounds = roundRobinRounds(teams.length);
      for (let r = 0; r < rounds.length; r++) {
        for (let i = 0; i < rounds[r].length; i++) {
          const [a, b] = rounds[r][i];
          if (b === null) continue; // 不会发生：roundRobinRounds 已过滤轮空对
          await tx.match.create({
            data: {
              tournamentId,
              round: r + 1,
              matchIndex: i,
              stage: 'GROUP',
              homeTeamId: withSeed[a].id,
              awayTeamId: withSeed[b].id,
              status: 'READY',
              courtNo: (i % t.courtCount) + 1,
            },
          });
        }
      }
      matchCount = rounds.reduce((s, r) => s + r.length, 0);
      if (teams.length > 10) {
        warnings.push(`单循环共 ${matchCount} 场，队伍较多建议改用「小组赛+淘汰赛」赛制`);
      }
      return;
    }

    if (t.format === 'KNOCKOUT') {
      const bracket = buildBracket(teams.length);
      matchCount = await materializeKnockout({
        tx,
        tournamentId,
        bracket,
        teamsBySeed: withSeed,
        startRound: 1,
        courtCount: t.courtCount,
      });
      return;
    }

    // GROUP_KNOCKOUT：蛇形分组 + 各组循环
    let groupCount = Math.max(1, Math.min(t.groupCount, Math.floor(teams.length / 2)));
    if (groupCount < 1) groupCount = 1;
    if (groupCount === 1) {
      warnings.push('队伍数量较少，已合并为一个小组，小组赛后按名次出线进行淘汰赛');
    }
    const groupIdx = snakeGroups(teams.length, groupCount);
    const groupIds: string[] = [];
    const groupRounds: Pairing[][][] = [];
    for (let gi = 0; gi < groupCount; gi++) {
      const gTeams = groupIdx[gi].map((idx) => withSeed[idx]);
      const g = await tx.group.create({
        data: { tournamentId, name: String.fromCharCode(65 + gi) },
      });
      groupIds.push(g.id);
      for (const tm of gTeams) {
        await tx.team.update({ where: { id: tm.id }, data: { groupId: g.id } });
      }
      groupRounds.push(roundRobinRounds(gTeams.length));
    }
    const waves = interleaveGroupRounds(groupRounds);
    for (let w = 0; w < waves.length; w++) {
      for (let i = 0; i < waves[w].length; i++) {
        const { groupIndex, pair } = waves[w][i];
        const gTeams = groupIdx[groupIndex].map((idx) => withSeed[idx]);
        await tx.match.create({
          data: {
            tournamentId,
            round: w + 1,
            matchIndex: i,
            stage: 'GROUP',
            groupId: groupIds[groupIndex],
            homeTeamId: gTeams[pair[0]].id,
            awayTeamId: gTeams[pair[1] as number].id,
            status: 'READY',
            courtNo: (i % t.courtCount) + 1,
          },
        });
      }
    }
    matchCount = waves.reduce((s, w) => s + w.length, 0);
  });

  await db.tournament.update({ where: { id: tournamentId }, data: { status: 'SCHEDULED' } });
  return { warnings, matchCount };
}

/** 小组赛全部结束后，按各组名次生成淘汰赛对阵 */
export async function generateKnockoutStage(tournamentId: string): Promise<GenerateResult> {
  const t = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!t) throw new GenerateError('赛事不存在');
  if (t.format !== 'GROUP_KNOCKOUT') throw new GenerateError('该赛制无需单独生成淘汰赛');
  if (!['SCHEDULED', 'IN_PROGRESS'].includes(t.status)) {
    throw new GenerateError('当前状态不允许生成淘汰赛');
  }

  const groups = await db.group.findMany({
    where: { tournamentId },
    include: { teams: true },
    orderBy: { name: 'asc' },
  });
  if (groups.length === 0) throw new GenerateError('请先生成小组赛程');
  const existingKo = await db.match.count({ where: { tournamentId, stage: 'KNOCKOUT' } });
  if (existingKo > 0) throw new GenerateError('淘汰赛对阵已生成，如需重新生成请先联系管理员');

  const groupMatches = await db.match.findMany({ where: { tournamentId, stage: 'GROUP' } });
  const unfinished = groupMatches.filter(
    (m) => m.status !== 'FINISHED' && m.status !== 'WALKOVER',
  );
  if (unfinished.length > 0) {
    throw new GenerateError(`小组赛还有 ${unfinished.length} 场未结束，无法生成淘汰赛对阵`);
  }

  // 各组排名
  const rules = getRules(t.rulesId);
  const standingsByGroup = new Map<string, Map<string, number>>(); // groupId → (teamId → rank)
  for (const g of groups) {
    const gTeams = [...g.teams].sort((a, b) => a.seed - b.seed);
    const rows = computeStandings({
      teamIds: gTeams.map((tm) => tm.id),
      matches: groupMatches
        .filter((m) => m.groupId === g.id)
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
    standingsByGroup.set(g.id, new Map(rows.map((row) => [row.teamId, row.rank])));
  }

  // 出线排位 → 种子序列。小组人数不足时对应名次没有队伍（如 7 人 3 组、每组出线 4 名），
  // 种子序列中间会出现空洞，与镜像位凑成「双轮空场次」，导致淘汰赛对阵根本生成不了；
  // 这里把实际出线的队伍按原顺序压紧后重新编号，轮空只留在首轮的高种子位。
  const advance = t.advancePerGroup;
  const order = qualifierSeedOrder(groups.length, advance);
  const slotted: (Team | null)[] = order.map((ref) => {
    const g = groups[ref.groupIndex];
    const rankMap = standingsByGroup.get(g.id);
    const teamId = [...(rankMap?.entries() ?? [])].find(([, rank]) => rank === ref.rank)?.[0];
    return teamId ? (g.teams.find((tm) => tm.id === teamId) ?? null) : null;
  });
  const teamsBySeed: Team[] = slotted.filter((tm): tm is Team => tm !== null);
  const qualified = teamsBySeed.length;
  if (qualified < 2) throw new GenerateError('出线队伍不足，无法生成淘汰赛');

  const warnings: string[] = [];
  if (qualified < order.length) {
    warnings.push(`${order.length - qualified} 个出线名额因小组人数不足轮空，已按实际出线队伍重新排定种子`);
  }

  const startRound = Math.max(0, ...groupMatches.map((m) => m.round)) + 1;
  let matchCount = 0;
  await db.$transaction(async (tx) => {
    const bracket = buildBracket(order.length);
    matchCount = await materializeKnockout({
      tx,
      tournamentId,
      bracket,
      teamsBySeed,
      startRound,
      courtCount: t.courtCount,
    });
  });

  return { warnings, matchCount };
}
