import { describe, expect, it } from 'vitest';
import { SCORING_RULES, getRules } from './rules';
import { isGameOver, parseScoreLog, replayMatch, serializeScoreLog, type Side } from './engine';

const R15 = SCORING_RULES.BWF_15;
const R21 = SCORING_RULES.BWF_21;

describe('计分规则预设', () => {
  it('默认使用 BWF 15 分制（2027 新规）', () => {
    expect(getRules(undefined).id).toBe('BWF_15');
    expect(getRules('BWF_15').pointsPerGame).toBe(15);
    expect(getRules('BWF_15').hardCap).toBe(21);
    expect(getRules('BWF_15').intervalAt).toBe(8);
    expect(getRules('BWF_15').effectiveFrom).toBe('2027-01-04');
  });

  it('BWF 21 分制预设参数正确', () => {
    expect(R21.pointsPerGame).toBe(21);
    expect(R21.hardCap).toBe(30);
    expect(R21.intervalAt).toBe(11);
    expect(R21.effectiveFrom).toBeNull();
  });
});

describe('15 分制局点判定（isGameOver）', () => {
  it.each([
    [{ a: 15, b: 0 }, true],
    [{ a: 15, b: 13 }, true],
    [{ a: 15, b: 14 }, false], // 15-14 不是终局：14 平后需净胜 2 分
    [{ a: 16, b: 14 }, true],
    [{ a: 20, b: 18 }, true],
    [{ a: 20, b: 19 }, false], // 还需拉开 2 分
    [{ a: 20, b: 20 }, false], // 封顶局点：还需 1 分
    [{ a: 21, b: 20 }, true], // 20 平后先得 21 分者胜（单局最高 21）
    [{ a: 21, b: 19 }, true], // 理论不可达，但判定一致
    [{ a: 8, b: 6 }, false],
  ])('%j → %j', (game, expected) => {
    expect(isGameOver(game, R15)).toBe(expected);
  });
});

describe('21 分制局点判定（isGameOver）', () => {
  it.each([
    [{ a: 21, b: 19 }, true],
    [{ a: 21, b: 20 }, false], // 20 平后需净胜 2 分
    [{ a: 22, b: 20 }, true],
    [{ a: 29, b: 28 }, false],
    [{ a: 30, b: 28 }, true],
    [{ a: 30, b: 29 }, true], // 29 平封顶：先得 30 分者胜
    [{ a: 31, b: 29 }, false], // 超过封顶，非法
  ])('%j → %j', (game, expected) => {
    expect(isGameOver(game, R21)).toBe(expected);
  });
});

function points(side: Side, n: number): Side[] {
  return Array.from({ length: n }, () => side);
}

/** home/away 交替得分序列（用于构造平分与封顶局面） */
function alternating(n: number): Side[] {
  return Array.from({ length: n * 2 }, (_, i) => (i % 2 === 0 ? 'home' : 'away'));
}

describe('整场回放（replayMatch）', () => {

  it('15 分制：直落两局获胜', () => {
    const log = [...points('home', 15), ...points('home', 15)];
    const snap = replayMatch(log, R15);
    expect(snap.finished).toBe(true);
    expect(snap.winner).toBe('home');
    expect(snap.games.map((g) => `${g.a}-${g.b}`)).toEqual(['15-0', '15-0']);
    expect(snap.gamesWon).toEqual({ home: 2, away: 0 });
  });

  it('15 分制：打满三局、决胜局 21-20 封顶', () => {
    // 第一局 home 15-9（away 先得 9 分）；第二局 away 16-14（平分后拉开）；
    // 第三局交替得分到 20 平，home 封顶制胜
    const g1 = [...points('away', 9), ...points('home', 15)];
    const g2 = [...points('home', 14), ...points('away', 14), ...points('away', 2)];
    const g3: Side[] = [...alternating(20), 'home']; // 交替到 20-20，home 封顶制胜
    const snap = replayMatch([...g1, ...g2, ...g3], R15);
    expect(snap.finished).toBe(true);
    expect(snap.winner).toBe('home');
    expect(snap.games.map((g) => `${g.a}-${g.b}`)).toEqual(['15-9', '14-16', '21-20']);
  });

  it('比赛未结束时不产出终局', () => {
    const snap = replayMatch(points('home', 14), R15);
    expect(snap.finished).toBe(false);
    expect(snap.games).toHaveLength(0);
    expect(snap.current).toEqual({ a: 14, b: 0 });
  });

  it('结束后的多余记录分被忽略', () => {
    const log = [...points('home', 15), ...points('home', 15), ...points('away', 10)];
    const snap = replayMatch(log, R15);
    expect(snap.finished).toBe(true);
    expect(snap.games).toHaveLength(2);
  });

  it('悔分 = 截断序列重放（逐分引擎天然支持）', () => {
    const log = [...points('home', 15), ...points('home', 15)];
    const afterUndo = replayMatch(log.slice(0, -1), R15); // 最后一分悔掉
    expect(afterUndo.finished).toBe(false);
    expect(afterUndo.current).toEqual({ a: 14, b: 0 });
    expect(afterUndo.games).toHaveLength(1);
  });

  it('21 分制：三局决胜、决胜局 30-29 封顶', () => {
    const g1 = [...points('away', 15), ...points('home', 21)]; // home 21-15
    const g2 = [...points('home', 18), ...points('away', 21)]; // away 21-18
    // 交替得分到 29-29（未触发任何终局条件），away 封顶制胜
    const g3: Side[] = [...alternating(29), 'away'];
    const snap = replayMatch([...g1, ...g2, ...g3], R21);
    expect(snap.finished).toBe(true);
    expect(snap.winner).toBe('away');
    expect(snap.games.map((g) => `${g.a}-${g.b}`)).toEqual(['21-15', '18-21', '29-30']);
  });
});

describe('间歇提示（intervalDue）', () => {
  it('15 分制：一方先到 8 分提示间歇', () => {
    expect(replayMatch(points('home', 8), R15).intervalDue).toBe(true);
    expect(replayMatch(points('home', 7), R15).intervalDue).toBe(false);
  });

  it('21 分制：一方先到 11 分提示间歇', () => {
    expect(replayMatch(points('home', 11), R21).intervalDue).toBe(true);
    expect(replayMatch(points('home', 10), R21).intervalDue).toBe(false);
  });
});

describe('scoreLog 序列化', () => {
  it('往返一致且容错', () => {
    const log: Side[] = ['home', 'away', 'home'];
    const raw = serializeScoreLog(log);
    expect(parseScoreLog(raw)).toEqual(log);
    expect(parseScoreLog('not json')).toEqual([]);
    expect(parseScoreLog('{"a":1}')).toEqual([]);
    expect(parseScoreLog(null)).toEqual([]);
  });
});
