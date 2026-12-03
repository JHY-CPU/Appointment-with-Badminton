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
type MatchDataUpdate = Prisma.MatchUncheckedUpdateManyInput;

/** 乐观锁重试次数：updatedAt 作为版本号，并发记分冲突时重读重算后重试 */
const MAX_OP_ATTEMPTS = 5;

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

/** 赛事进行中才允许改成绩（赛事结束后记分台只读） */
function ensureTournamentInProgress(m: MatchWithTournament): void {
  if (m.tournament.status !== 'IN_PROGRESS') {
    throw new MatchOpError('赛事已结束，不能再修改成绩');
  }
}

/**
 * 乐观锁更新本场比赛：以「scoreLog + status」作为版本号做条件更新。
 * 用 scoreLog 而不是 updatedAt：SQLite 时间戳只有毫秒精度，同一毫秒内的并发写会误判为
 * 未变更；scoreLog 每次记分都会变化，是更可靠的业务版本号。
 * 返回 false 表示读到的版本已被其他请求改过，调用方需重读重算后重试。
 */
async function casUpdate(m: MatchWithTournament, data: MatchDataUpdate): Promise<boolean> {
  const result = await db.match.updateMany({
    where: { id: m.id, scoreLog: m.scoreLog, status: m.status },
    data,
  });
  return result.count > 0;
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
  for (let attempt = 0; attempt < MAX_OP_ATTEMPTS; attempt += 1) {
    const m = await loadMatch(matchId);
    if (m.tournament.status !== 'IN_PROGRESS') throw new MatchOpError('赛事未开始，无法记分');
    if (!['READY', 'IN_PROGRESS'].includes(m.status)) throw new MatchOpError('当前比赛状态不可记分');
    winnerTeamIdOf(m, side); // 确保双方已确定

    const log = parseScoreLog(m.scoreLog);
    log.push(side);
    const snap = replayMatch(log, getRules(m.tournament.rulesId));
    const winnerTeamId = snap.finished ? winnerTeamIdOf(m, snap.winner as Side) : null;

    const ok = await casUpdate(m, {
      scoreLog: serializeScoreLog(log),
      status: snap.finished ? 'FINISHED' : 'IN_PROGRESS',
      winnerTeamId,
    });
    if (!ok) continue;
    // 本场更新成功后再做晋级联动；feedNext 重复写入同一胜者是无害的
    if (winnerTeamId) await feedNext(m.id, winnerTeamId);
    return snap;
  }
  throw new MatchOpError('记分冲突，请重试');
}

/** 悔 1 分 */
export async function undoPoint(matchId: string): Promise<MatchSnapshot> {
  for (let attempt = 0; attempt < MAX_OP_ATTEMPTS; attempt += 1) {
    const m = await loadMatch(matchId);
    ensureTournamentInProgress(m);
    const log = parseScoreLog(m.scoreLog);
    if (log.length === 0) {
      if (m.status === 'WALKOVER' || m.status === 'FINISHED') {
        throw new MatchOpError('该场为判负结果，请使用「重置」撤销');
      }
      throw new MatchOpError('没有可撤销的分数');
    }
    const wasFinished = m.status === 'FINISHED';
    if (wasFinished) await ensureNextNotStarted(m.id);
    log.pop();
    const snap = replayMatch(log, getRules(m.tournament.rulesId));
    const ok = await casUpdate(m, {
      scoreLog: serializeScoreLog(log),
      status: log.length === 0 ? 'READY' : 'IN_PROGRESS',
      winnerTeamId: null,
    });
    if (!ok) continue;
    // 本场已回到未完成状态，再撤销晋级喂入（下一场没该胜者时为空操作，幂等）
    if (wasFinished && m.winnerTeamId) await unfeedNext(m.id, m.winnerTeamId);
    return snap;
  }
  throw new MatchOpError('记分冲突，请重试');
}

/** 重置比赛（清空比分，回到待赛状态） */
export async function resetMatch(matchId: string): Promise<void> {
  for (let attempt = 0; attempt < MAX_OP_ATTEMPTS; attempt += 1) {
    const m = await loadMatch(matchId);
    ensureTournamentInProgress(m);
    const wasDone = m.status === 'FINISHED' || m.status === 'WALKOVER';
    if (wasDone) await ensureNextNotStarted(m.id);
    const ok = await casUpdate(m, {
      scoreLog: '[]',
      status: 'READY',
      winnerTeamId: null,
    });
    if (!ok) continue;
    if (wasDone && m.winnerTeamId) await unfeedNext(m.id, m.winnerTeamId);
    return;
  }
  throw new MatchOpError('记分冲突，请重试');
}

/** 判负 / 弃权：直接指定胜者 */
export async function setWalkover(matchId: string, side: Side): Promise<void> {
  for (let attempt = 0; attempt < MAX_OP_ATTEMPTS; attempt += 1) {
    const m = await loadMatch(matchId);
    ensureTournamentInProgress(m);
    if (!['READY', 'IN_PROGRESS', 'PENDING'].includes(m.status)) {
      throw new MatchOpError('当前比赛状态不可判负');
    }
    const winnerTeamId = winnerTeamIdOf(m, side);
    const ok = await casUpdate(m, { status: 'WALKOVER', winnerTeamId });
    if (!ok) continue;
    await feedNext(m.id, winnerTeamId);
    return;
  }
  throw new MatchOpError('记分冲突，请重试');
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
