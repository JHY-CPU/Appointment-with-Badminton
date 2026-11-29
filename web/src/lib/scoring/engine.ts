// 计分引擎：以「逐分序列回放」为核心。
// 比赛数据库中只存逐分序列（scoreLog），局分/胜负全部由引擎推导——
// 天生支持悔分（回退序列重放即可），且不可能出现非法比分状态。
import { ScoringRules } from './rules';

export type Side = 'home' | 'away';

export interface CompletedGame {
  a: number;
  b: number;
  winner: Side;
}

export interface MatchSnapshot {
  /** 已完成的局 */
  games: CompletedGame[];
  /** 当前进行中的局（完赛后为 0-0 占位） */
  current: { a: number; b: number };
  gamesWon: { home: number; away: number };
  finished: boolean;
  winner: Side | null;
  /** 当前局是否已到技术间歇提示点（展示用，不强制） */
  intervalDue: boolean;
}

/** 判定一局是否已结束（同时是合法终局的判据） */
export function isGameOver(g: { a: number; b: number }, r: ScoringRules): boolean {
  const hi = Math.max(g.a, g.b);
  const lo = Math.min(g.a, g.b);
  // 正常制胜分：到达 pointsPerGame 且净胜 ≥2（如 15-13 / 21-19）
  if (hi === r.pointsPerGame && hi - lo >= 2) return true;
  // 平分后拉开 2 分（如 16-14 / 22-20；封顶前）
  if (hi > r.pointsPerGame && hi - lo === 2 && hi <= r.hardCap) return true;
  // 封顶局点：cap-1 平后再得 1 分（20-20→21-20 / 29-29→30-29）
  if (hi === r.hardCap && lo === r.hardCap - 1) return true;
  return false;
}

/**
 * 回放逐分序列，推导完整比赛状态。
 * 序列中多余的分（比赛结束后仍记录的）自动忽略。
 */
export function replayMatch(log: Side[], r: ScoringRules): MatchSnapshot {
  const games: CompletedGame[] = [];
  let cur = { a: 0, b: 0 };
  const gamesWon = { home: 0, away: 0 };
  let finished = false;
  let winner: Side | null = null;

  for (const side of log) {
    if (finished) break;
    cur = side === 'home' ? { ...cur, a: cur.a + 1 } : { ...cur, b: cur.b + 1 };
    if (isGameOver(cur, r)) {
      const w: Side = cur.a > cur.b ? 'home' : 'away';
      games.push({ a: cur.a, b: cur.b, winner: w });
      gamesWon[w] += 1;
      cur = { a: 0, b: 0 };
      if (gamesWon[w] >= r.gamesToWin) {
        finished = true;
        winner = w;
      }
    }
  }

  const intervalDue =
    !finished && Math.max(cur.a, cur.b) >= r.intervalAt;
  return { games, current: cur, gamesWon, finished, winner, intervalDue };
}

/** 解析数据库中的逐分 JSON 字符串，容错处理 */
export function parseScoreLog(raw: string | null | undefined): Side[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((s): s is Side => s === 'home' || s === 'away');
  } catch {
    return [];
  }
}

export function serializeScoreLog(log: Side[]): string {
  return JSON.stringify(log);
}
