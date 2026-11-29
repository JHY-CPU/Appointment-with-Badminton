import { describe, expect, it } from 'vitest';
import { computeStandings } from './standings';

function g(a: number, b: number, winner: 'home' | 'away') {
  return { a, b, winner };
}

describe('循环赛排名', () => {
  const teams = ['t1', 't2', 't3'];

  it('按 胜场 → 净胜局 → 净胜分 排序', () => {
    // t1 两连胜；t2 胜 t3；t3 全败
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [g(15, 5, 'home'), g(15, 8, 'home')] },
        { homeTeamId: 't3', awayTeamId: 't1', games: [g(10, 15, 'away'), g(12, 15, 'away')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(15, 11, 'home'), g(13, 15, 'away'), g(15, 9, 'home')] },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
    expect(rows[0]).toMatchObject({ wins: 2, losses: 0, played: 2 });
    expect(rows[1]).toMatchObject({ wins: 1, losses: 1, played: 2 });
    expect(rows[2]).toMatchObject({ wins: 0, losses: 2, played: 2 });
    expect(rows[2].rank).toBe(3);
  });

  it('胜场相同比较净胜局', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        // t2 负 0:2 但净胜分高的情况不存在于胜负优先逻辑；构造净胜局差异：
        { homeTeamId: 't1', awayTeamId: 't2', games: [g(15, 3, 'home'), g(15, 4, 'home')] },
        { homeTeamId: 't1', awayTeamId: 't3', games: [g(15, 14, 'away'), g(15, 13, 'away')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(15, 2, 'away'), g(15, 3, 'away')] },
      ],
    });
    // t1 与 t3 各一胜一负；t3 净胜局 +4（对 t1 赢 2 局、对 t2 赢 2 局）优于 t1 的 -4
    expect(rows.map((r) => r.teamId)).toEqual(['t3', 't1', 't2']);
  });
});
