import { describe, expect, it } from 'vitest';
import { assignCourts, assignCourtsByIndices } from './schedule';
import { buildBracket, type BracketMatch } from './knockout';
import { roundRobinRounds } from './roundRobin';

/** 首轮实际创建的场次：双方都是真实种子（轮空场次不创建比赛） */
function isRealFirstRoundMatch(m: BracketMatch, teamCount: number): boolean {
  if (m.home.type !== 'seed' || m.away.type !== 'seed') return false;
  return m.home.seed <= teamCount && m.away.seed <= teamCount;
}

/**
 * 模拟 generate.materializeKnockout 的场地分配输入：
 * bracket round → 该轮实际创建的比赛在 bracket 内的原始 index 列表。
 */
function createdIndexMatrix(teamCount: number): number[][] {
  const bracket = buildBracket(teamCount);
  return bracket.rounds.map((round, r) =>
    r === 0
      ? round.filter((m) => isRealFirstRoundMatch(m, teamCount)).map((m) => m.index)
      : round.map((m) => m.index),
  );
}

describe('同轮场地分配 assignCourts', () => {
  it('单循环 6 队 2 场地：每轮 3 场，场地号在 1..2 内循环复用（已知限制）', () => {
    const rounds = roundRobinRounds(6);
    const assignments = assignCourts(rounds.map((r) => r.length), 2);
    expect(assignments.length).toBe(rounds.reduce((s, r) => s + r.length, 0));
    for (const a of assignments) {
      expect(a.courtNo).toBeGreaterThanOrEqual(1);
      expect(a.courtNo).toBeLessThanOrEqual(2);
    }
    // 第 1 轮 3 场 → [1, 2, 1]；当前模型无子轮次字段，超出场地数的场次循环复用场地号
    expect(assignments.filter((a) => a.round === 1).map((a) => a.courtNo)).toEqual([1, 2, 1]);
  });

  it('场地数充足时按序分配', () => {
    expect(assignCourts([3], 3).map((a) => a.courtNo)).toEqual([1, 2, 3]);
  });
});

describe('淘汰赛场地分配 assignCourtsByIndices', () => {
  it('6 人赛首轮轮空：按原始 bracket index 显式映射，不再错位', () => {
    const indices = createdIndexMatrix(6);
    // 6 人赛 bracket size=8：首轮真实比赛为 index 1、3（index 0、2 为轮空场次，不创建）
    expect(indices[0]).toEqual([1, 3]);
    const firstRound = assignCourtsByIndices(indices, 2).filter((a) => a.round === 1);
    expect(firstRound).toEqual([
      { round: 1, matchIndex: 1, courtNo: 1 },
      { round: 1, matchIndex: 3, courtNo: 2 },
    ]);
    // 不再出现「压缩序号 0 找不到比赛、真实比赛 3 没有场地」
    expect(firstRound.some((a) => a.matchIndex === 0)).toBe(false);
    expect(firstRound.every((a) => a.courtNo >= 1 && a.courtNo <= 2)).toBe(true);
  });

  it('5 人赛：首轮仅 1 场真实比赛（其余 3 场轮空），直接分配 1 号场地', () => {
    const indices = createdIndexMatrix(5);
    expect(indices[0]).toEqual([1]);
    const firstRound = assignCourtsByIndices(indices, 3).filter((a) => a.round === 1);
    expect(firstRound.map((a) => [a.matchIndex, a.courtNo])).toEqual([[1, 1]]);
  });

  it('7 人赛：首轮 3 场、2 片场地，超出场地数的场次循环复用场地号', () => {
    const indices = createdIndexMatrix(7);
    expect(indices[0]).toEqual([1, 2, 3]);
    const firstRound = assignCourtsByIndices(indices, 2).filter((a) => a.round === 1);
    expect(firstRound.map((a) => [a.matchIndex, a.courtNo])).toEqual([
      [1, 1],
      [2, 2],
      [3, 1],
    ]);
  });

  it('后续轮次无轮空：index 连续并按序分配', () => {
    const indices = createdIndexMatrix(6);
    expect(indices[1]).toEqual([0, 1]);
    expect(indices[2]).toEqual([0]);
    const later = assignCourtsByIndices(indices, 2).filter((a) => a.round >= 2);
    expect(later.map((a) => [a.round, a.matchIndex, a.courtNo])).toEqual([
      [2, 0, 1],
      [2, 1, 2],
      [3, 0, 1],
    ]);
  });
});
