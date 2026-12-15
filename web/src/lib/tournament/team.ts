// 团体赛（五场三胜）：排兵布阵与比赛生成
// 五场：男单 MS / 女单 WS / 男双 MD / 女双 WD / 混双 XD；A 队恒为主队，B 队为客队。
import { db } from '@/lib/db';

export class TeamLineupError extends Error {}

export const TEAM_TYPES = [
  { key: 'MS', label: '男单', singles: true },
  { key: 'WS', label: '女单', singles: true },
  { key: 'MD', label: '男双', singles: false },
  { key: 'WD', label: '女双', singles: false },
  { key: 'XD', label: '混双', singles: false },
] as const;

export interface TeamLineupPayload {
  teamAName: string;
  teamBName: string;
  sides: { A: string[]; B: string[] };
  lineup: {
    MS: { a: string; b: string };
    WS: { a: string; b: string };
    MD: { a: [string, string]; b: [string, string] };
    WD: { a: [string, string]; b: [string, string] };
    XD: { a: [string, string]; b: [string, string] };
  };
}

function playersOf(entry: { a: string; b: string } | { a: [string, string]; b: [string, string] }, side: 'a' | 'b'): string[] {
  const v = entry[side];
  return Array.isArray(v) ? v : [v];
}

function genderOf(
  userById: Map<string, { gender: string }>,
  userId: string,
): 'MALE' | 'FEMALE' | 'UNKNOWN' {
  const g = userById.get(userId)?.gender ?? 'UNKNOWN';
  return g === 'MALE' || g === 'FEMALE' ? g : 'UNKNOWN';
}

/** 保存排兵布阵：生成 A/B 两队五个类型的比赛（A 恒为主队）。
 * 已有完赛/进行中比分时需携带 force 标记，否则拒绝（防误操作清空比分）。 */
export async function saveLineup(tournamentId: string, payload: TeamLineupPayload, force = false) {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    include: { registrations: { include: { user: { select: { id: true, gender: true } } } } },
  });
  if (!t) throw new TeamLineupError('赛事不存在');
  if (t.format !== 'TEAM') throw new TeamLineupError('仅团体赛支持排兵布阵');
  // SCHEDULED：无比分可随意调整；IN_PROGRESS：允许紧急调阵（选手受伤等），但清比分需 force
  if (!['GROUPING', 'SCHEDULED', 'IN_PROGRESS'].includes(t.status)) {
    throw new TeamLineupError('当前状态不允许排兵布阵');
  }

  // 比分保护：已有比赛记录过分数（或已完赛）时要求显式确认
  const scoredCount = await db.match.count({
    where: {
      tournamentId,
      stage: 'TEAM',
      OR: [{ status: { in: ['FINISHED', 'WALKOVER', 'IN_PROGRESS'] } }, { scoreLog: { not: '[]' } }],
    },
  });
  if (scoredCount > 0 && !force) {
    throw new TeamLineupError(
      `已有 ${scoredCount} 场比赛产生比分，重新排阵将清空它们。确认无误请使用强制重排`,
    );
  }

  const teamAName = payload.teamAName.trim().slice(0, 20) || 'A 队';
  const teamBName = payload.teamBName.trim().slice(0, 20) || 'B 队';
  if (teamAName === teamBName) throw new TeamLineupError('两个队的名称不能相同');

  // 报名与 side 校验
  const approved = t.registrations.filter((r) => r.status === 'APPROVED');
  const approvedIds = new Set(approved.map((r) => r.userId));
  const userById = new Map(approved.map((r) => [r.userId, r.user]));
  for (const [sideName, ids] of [
    ['A 队', payload.sides.A],
    ['B 队', payload.sides.B],
  ] as const) {
    if (ids.length < 3) throw new TeamLineupError(`${sideName}至少需要 3 名选手（男单/女单/双打搭配）`);
    for (const uid of ids) {
      if (!approvedIds.has(uid)) throw new TeamLineupError(`${sideName}中包含未通过报名的选手`);
    }
    if (new Set(ids).size !== ids.length) throw new TeamLineupError(`${sideName}中存在重复选手`);
  }
  if (payload.sides.A.some((u) => payload.sides.B.includes(u))) {
    throw new TeamLineupError('同一名选手不能同时出现在两个队');
  }

  // 排阵校验：每场 A/B 侧选手必须分别属于 sides.A / sides.B（不能跨队借人），
  // 同一人不得同时出现在同一场两侧；团体赛允许兼项（同一人可打多场），不在此限制。
  const sideA = new Set(payload.sides.A);
  const sideB = new Set(payload.sides.B);
  for (const type of TEAM_TYPES) {
    const entry = payload.lineup[type.key as keyof TeamLineupPayload['lineup']];
    if (!entry) throw new TeamLineupError(`缺少 ${type.label} 的排阵`);
    const aPlayers = playersOf(entry, 'a');
    const bPlayers = playersOf(entry, 'b');
    const need = type.singles ? 1 : 2;
    if (aPlayers.length !== need || bPlayers.length !== need) {
      throw new TeamLineupError(`${type.label} 人数不正确（每方 ${need} 人）`);
    }
    const all = [...aPlayers, ...bPlayers];
    if (new Set(all).size !== all.length) {
      throw new TeamLineupError(`${type.label} 中存在重复选手`);
    }
    for (const uid of aPlayers) {
      if (!approvedIds.has(uid) || !sideA.has(uid)) {
        throw new TeamLineupError(`${type.label} 中 A 队选手不在本队报名名单内`);
      }
    }
    for (const uid of bPlayers) {
      if (!approvedIds.has(uid) || !sideB.has(uid)) {
        throw new TeamLineupError(`${type.label} 中 B 队选手不在本队报名名单内`);
      }
    }
    // 性别校验（性别已知时严格执行；UNKNOWN 放行，避免历史账号无法参赛）
    for (const uid of all) {
      const g = genderOf(userById, uid);
      if (type.key === 'MS' && g === 'FEMALE') throw new TeamLineupError(`男单出现女选手`);
      if (type.key === 'WS' && g === 'MALE') throw new TeamLineupError(`女单出现男选手`);
      if (type.key === 'MD' && g === 'FEMALE') throw new TeamLineupError(`男双出现女选手`);
      if (type.key === 'WD' && g === 'MALE') throw new TeamLineupError(`女双出现男选手`);
    }
    if (type.key === 'XD') {
      for (const pair of [aPlayers, bPlayers]) {
        const known = pair.map((u) => genderOf(userById, u)).filter((g) => g !== 'UNKNOWN');
        if (known.length === 2 && known[0] === known[1]) {
          throw new TeamLineupError(`混双需要一男一女`);
        }
      }
    }
  }

  await db.$transaction(async (tx) => {
    // 清理旧排阵
    await tx.match.deleteMany({ where: { tournamentId, stage: 'TEAM' } });
    await tx.team.deleteMany({ where: { tournamentId } });
    await tx.tournament.update({
      where: { id: tournamentId },
      data: { teamAName, teamBName },
    });
    // side 写回报名：先清空所有已通过报名的旧分队标记，避免被调出队伍的选手还留着原分队
    await tx.registration.updateMany({
      where: { tournamentId, status: 'APPROVED', side: { not: null } },
      data: { side: null },
    });
    for (const uid of payload.sides.A) {
      await tx.registration.update({
        where: { tournamentId_userId: { tournamentId, userId: uid } },
        data: { side: 0 },
      });
    }
    for (const uid of payload.sides.B) {
      await tx.registration.update({
        where: { tournamentId_userId: { tournamentId, userId: uid } },
        data: { side: 1 },
      });
    }
    // 生成五场比赛
    for (let i = 0; i < TEAM_TYPES.length; i++) {
      const type = TEAM_TYPES[i];
      const entry = payload.lineup[type.key as keyof TeamLineupPayload['lineup']];
      const aPlayers = playersOf(entry, 'a');
      const bPlayers = playersOf(entry, 'b');
      const teamA = await tx.team.create({
        data: {
          tournamentId,
          name: `${teamAName}·${type.label}`,
          player1Id: aPlayers[0],
          ...(aPlayers[1] ? { player2Id: aPlayers[1] } : {}),
        },
      });
      const teamB = await tx.team.create({
        data: {
          tournamentId,
          name: `${teamBName}·${type.label}`,
          player1Id: bPlayers[0],
          ...(bPlayers[1] ? { player2Id: bPlayers[1] } : {}),
        },
      });
      await tx.match.create({
        data: {
          tournamentId,
          round: i + 1,
          matchIndex: 0,
          stage: 'TEAM',
          homeTeamId: teamA.id,
          awayTeamId: teamB.id,
          status: 'READY',
        },
      });
    }
  });

  // 状态推进
  const t2 = await db.tournament.findUnique({ where: { id: tournamentId }, select: { status: true } });
  if (t2?.status === 'GROUPING') {
    await db.tournament.update({ where: { id: tournamentId }, data: { status: 'SCHEDULED' } });
  }

  return { matchCount: TEAM_TYPES.length };
}
