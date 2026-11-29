// 记分操作：逐分记分 / 悔分 / 重置 / 轮空判负 / 场地调整
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getRules } from '@/lib/scoring/rules';
import {
  parseScoreLog,
  replayMatch,
  serializeScoreLog,
  type MatchSnapshot,
  type Side,
} from '@/lib/scoring/engine';

export class MatchOpError extends Error {}

type MatchWithTournament = Prisma.MatchGetPayload<{ include: { tournament: true } }>;

async function loadMatch(matchId: string): Promise<MatchWithTournament> {
  const m = await db.match.findUnique({
    where: { id: matchId },
    include: { tournament: true },
  });
  if (!m) throw new MatchOpError('比赛不存在');
  return m;
}

function winnerTeamIdOf(m: MatchWithTournament, side: Side): string {
  const id = side === 'home' ? m.homeTeamId : m.awayTeamId;
  if (!id) throw new MatchOpError('对阵双方尚未确定');
  return id;
}

/** 晋级喂入：把胜者写进下一场对应槽位，双方齐则 READY */
async function feedNext(matchId: string, winnerTeamId: string): Promise<void> {
  const m = await db.match.findUnique({ where: { id: matchId } });
  if (!m?.nextMatchId) return;
  const next = await db.match.findUnique({ where: { id: m.nextMatchId } });
  if (!next || next.status !== 'PENDING') return;
  const isHome = m.nextMatchSlot === 'HOME';
  const homeAfter = isHome ? winnerTeamId : next.homeTeamId;
  const awayAfter = isHome ? next.awayTeamId : winnerTeamId;
  await db.match.update({
    where: { id: next.id },
    data: {
      ...(isHome ? { homeTeamId: winnerTeamId } : { awayTeamId: winnerTeamId }),
      ...(homeAfter && awayAfter ? { status: 'READY' } : {}),
    },
  });
}

/** 悔胜：从下一场移除该胜者 */
async function unfeedNext(matchId: string, winnerTeamId: string): Promise<void> {
  const m = await db.match.findUnique({ where: { id: matchId } });
  if (!m?.nextMatchId) return;
  const next = await db.match.findUnique({ where: { id: m.nextMatchId } });
  if (!next) return;
  const isHome = next.homeTeamId === winnerTeamId;
  const isAway = next.awayTeamId === winnerTeamId;
  if (!isHome && !isAway) return;
  const homeAfter = isHome ? null : next.homeTeamId;
  const awayAfter = isAway ? null : next.awayTeamId;
  await db.match.update({
    where: { id: next.id },
    data: {
      ...(isHome ? { homeTeamId: null } : { awayTeamId: null }),
      status: homeAfter && awayAfter ? 'READY' : 'PENDING',
    },
  });
}

/** 后续比赛未开打时才能悔胜 */
async function ensureNextNotStarted(matchId: string): Promise<void> {
  const m = await db.match.findUnique({ where: { id: matchId } });
  if (!m?.nextMatchId) return;
  const next = await db.match.findUnique({ where: { id: m.nextMatchId } });
  if (next && ['IN_PROGRESS', 'FINISHED', 'WALKOVER'].includes(next.status)) {
    throw new MatchOpError('后续场次已开始，无法悔分');
  }
}

/** 记 1 分 */
export async function applyPoint(matchId: string, side: Side): Promise<MatchSnapshot> {
  const m = await loadMatch(matchId);
  if (m.tournament.status !== 'IN_PROGRESS') throw new MatchOpError('赛事未开始，无法记分');
  if (!['READY', 'IN_PROGRESS'].includes(m.status)) throw new MatchOpError('当前比赛状态不可记分');
  winnerTeamIdOf(m, side); // 确保双方已确定

  const log = parseScoreLog(m.scoreLog);
  log.push(side);
  const snap = replayMatch(log, getRules(m.tournament.rulesId));

  await db.match.update({
    where: { id: m.id },
    data: {
      scoreLog: serializeScoreLog(log),
      status: snap.finished ? 'FINISHED' : 'IN_PROGRESS',
      winnerTeamId: snap.finished
        ? side === 'home'
          ? m.homeTeamId
          : m.awayTeamId
        : null,
    },
  });
  if (snap.finished) {
    await feedNext(m.id, winnerTeamIdOf(m, snap.winner as Side));
  }
  return snap;
}

/** 悔 1 分 */
export async function undoPoint(matchId: string): Promise<MatchSnapshot> {
  const m = await loadMatch(matchId);
  const log = parseScoreLog(m.scoreLog);
  if (log.length === 0) {
    if (m.status === 'WALKOVER' || m.status === 'FINISHED') {
      throw new MatchOpError('该场为判负结果，请使用「重置」撤销');
    }
    throw new MatchOpError('没有可撤销的分数');
  }
  if (m.status === 'FINISHED') {
    await ensureNextNotStarted(m.id);
    if (m.winnerTeamId) await unfeedNext(m.id, m.winnerTeamId);
  }
  log.pop();
  const snap = replayMatch(log, getRules(m.tournament.rulesId));
  await db.match.update({
    where: { id: m.id },
    data: {
      scoreLog: serializeScoreLog(log),
      status: log.length === 0 ? 'READY' : 'IN_PROGRESS',
      winnerTeamId: null,
    },
  });
  return snap;
}

/** 重置比赛（清空比分，回到待赛状态） */
export async function resetMatch(matchId: string): Promise<void> {
  const m = await loadMatch(matchId);
  if (m.status === 'FINISHED' || m.status === 'WALKOVER') {
    await ensureNextNotStarted(m.id);
    if (m.winnerTeamId) await unfeedNext(m.id, m.winnerTeamId);
  }
  await db.match.update({
    where: { id: m.id },
    data: { scoreLog: '[]', status: 'READY', winnerTeamId: null },
  });
}

/** 判负 / 弃权：直接指定胜者 */
export async function setWalkover(matchId: string, side: Side): Promise<void> {
  const m = await loadMatch(matchId);
  if (!['READY', 'IN_PROGRESS', 'PENDING'].includes(m.status)) {
    throw new MatchOpError('当前比赛状态不可判负');
  }
  const winnerTeamId = winnerTeamIdOf(m, side);
  await db.match.update({
    where: { id: m.id },
    data: { status: 'WALKOVER', winnerTeamId },
  });
  await feedNext(m.id, winnerTeamId);
}

/** 调整场地号 */
export async function setCourt(matchId: string, courtNo: number): Promise<void> {
  if (!Number.isInteger(courtNo) || courtNo < 0 || courtNo > 64) {
    throw new MatchOpError('场地号不合法');
  }
  await db.match.update({
    where: { id: matchId },
    data: { courtNo: courtNo === 0 ? null : courtNo },
  });
}
