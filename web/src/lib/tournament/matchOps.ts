// 记分操作：逐分记分 / 悔分 / 重置 / 轮空判负 / 场地调整
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getRules } from '@/lib/scoring/rules';
import { invalidateLeaderboard } from '@/lib/leaderboard';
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
type Tx = Prisma.TransactionClient;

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

/**
 * 是否为 SQLite 写锁竞争（database is locked、事务冲突、等锁超时）。
 * 这种错误发生在事务开头，整个事务已回滚，重读后重试即可。
 */
function isWriteBusy(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'P2034' || code === 'P2028' || code === 'P1008') return true;
  return /database is locked|SQLITE_BUSY/i.test(err instanceof Error ? err.message : String(err));
}

/**
 * 条件更新本场比赛，并在同一个事务里做晋级联动。
 * 条件更新是事务的第一条语句，一开始就拿到 SQLite 写锁，后面的联动（读本场、改下一场）
 * 与同一场比赛的其他记分操作互斥。分开做时，同一场比赛的「记完最后一分 / 判负」与
 * 「悔分 / 重置」同时到达，可能出现本场已回到待赛、胜者却仍被写进下一场。
 * 返回 false 表示读到的版本已被其他请求改过，或写锁竞争，调用方需重读重算后重试。
 */
async function casUpdateLinked(
  m: MatchWithTournament,
  data: MatchDataUpdate,
  link: { kind: 'feed' | 'unfeed'; winnerTeamId: string } | null,
): Promise<boolean> {
  // 没有联动时保持单条语句，不额外开事务
  if (!link) return casUpdate(m, data);
  try {
    return await db.$transaction(async (tx) => {
      const result = await tx.match.updateMany({
        where: { id: m.id, scoreLog: m.scoreLog, status: m.status },
        data,
      });
      if (result.count === 0) return false;
      if (link.kind === 'feed') await feedNext(tx, m, link.winnerTeamId);
      else await unfeedNext(tx, m, link.winnerTeamId);
      return true;
    });
  } catch (err) {
    if (isWriteBusy(err)) return false;
    throw err;
  }
}

/**
 * 晋级喂入：把胜者写进下一场对应槽位，双方齐则 READY。
 * 分两步做：先按「下一场仍在等待」的条件原子写入自己的槽位，再重读判断双方是否到齐。
 * 不能基于同一份快照判断——两场半决赛几乎同时结束时，各自只看到自己写入的那一侧，
 * 下一场会永远停在 PENDING。
 * 必须在已完成本场的那个事务里调用（见 casUpdateLinked）。
 */
async function feedNext(tx: Tx, m: MatchWithTournament, winnerTeamId: string): Promise<void> {
  if (!m.nextMatchId) return;
  const isHome = m.nextMatchSlot === 'HOME';
  const written = await tx.match.updateMany({
    where: { id: m.nextMatchId, status: 'PENDING' },
    data: isHome ? { homeTeamId: winnerTeamId } : { awayTeamId: winnerTeamId },
  });
  // 下一场已经不是 PENDING（已凑齐或已开打）：重复喂入同一胜者，无需处理
  if (written.count === 0) return;
  const next = await tx.match.findUnique({ where: { id: m.nextMatchId } });
  if (next?.homeTeamId && next.awayTeamId) {
    await tx.match.updateMany({
      where: { id: next.id, status: 'PENDING' },
      data: { status: 'READY' },
    });
  }
}

/**
 * 悔胜：从下一场移除该胜者。下一场还剩一支队时回到 PENDING，
 * 这样新的胜者产生后 feedNext 的条件写入才能命中。
 * 必须在把本场改回未完成的那个事务里调用（见 casUpdateLinked）。
 */
async function unfeedNext(tx: Tx, m: MatchWithTournament, winnerTeamId: string): Promise<void> {
  if (!m.nextMatchId) return;
  const next = await tx.match.findUnique({ where: { id: m.nextMatchId } });
  if (!next) return;
  const isHome = next.homeTeamId === winnerTeamId;
  const isAway = next.awayTeamId === winnerTeamId;
  if (!isHome && !isAway) return;
  const homeAfter = isHome ? null : next.homeTeamId;
  const awayAfter = isAway ? null : next.awayTeamId;
  await tx.match.update({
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

    // 打完最后一分时，晋级联动与本场的条件更新在同一个事务里；重复写入同一胜者是无害的
    const ok = await casUpdateLinked(
      m,
      {
        scoreLog: serializeScoreLog(log),
        status: snap.finished ? 'FINISHED' : 'IN_PROGRESS',
        winnerTeamId,
      },
      winnerTeamId ? { kind: 'feed', winnerTeamId } : null,
    );
    if (!ok) continue;
    invalidateLeaderboard();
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
    // 判负结果一律不能用「撤销上一分」回退：判负前记过的分数还留在 scoreLog 里，
    // 逐分回退会把比赛变回进行中，却不会撤回已经喂进下一轮的晋级
    if (m.status === 'WALKOVER') {
      throw new MatchOpError('该场为判负结果，请使用「重置」撤销');
    }
    if (log.length === 0) {
      if (m.status === 'FINISHED') {
        throw new MatchOpError('该场为判负结果，请使用「重置」撤销');
      }
      throw new MatchOpError('没有可撤销的分数');
    }
    const wasFinished = m.status === 'FINISHED';
    if (wasFinished) await ensureNextNotStarted(m.id);
    log.pop();
    const snap = replayMatch(log, getRules(m.tournament.rulesId));
    // 本场回到未完成状态，同一个事务里撤销晋级喂入（下一场没该胜者时为空操作，幂等）
    const ok = await casUpdateLinked(
      m,
      {
        scoreLog: serializeScoreLog(log),
        status: log.length === 0 ? 'READY' : 'IN_PROGRESS',
        winnerTeamId: null,
      },
      wasFinished && m.winnerTeamId ? { kind: 'unfeed', winnerTeamId: m.winnerTeamId } : null,
    );
    if (!ok) continue;
    invalidateLeaderboard();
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
    const ok = await casUpdateLinked(
      m,
      { scoreLog: '[]', status: 'READY', winnerTeamId: null },
      wasDone && m.winnerTeamId ? { kind: 'unfeed', winnerTeamId: m.winnerTeamId } : null,
    );
    if (!ok) continue;
    invalidateLeaderboard();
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
    const ok = await casUpdateLinked(m, { status: 'WALKOVER', winnerTeamId }, { kind: 'feed', winnerTeamId });
    if (!ok) continue;
    invalidateLeaderboard();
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
