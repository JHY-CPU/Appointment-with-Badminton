import { describe, expect, it } from 'vitest';
import { computeStandings } from './standings';
import { walkoverGames } from '@/lib/scoring/walkover';
import { SCORING_RULES } from '@/lib/scoring/rules';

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

describe('WALKOVER 判负排名', () => {
  const teams = ['t1', 't2', 't3'];
  const rowOf = (rows: ReturnType<typeof computeStandings>, teamId: string) =>
    rows.find((r) => r.teamId === teamId)!;

  it('主队弃权 / 客队胜：按 winnerTeamId 记胜负，不按空局分误判', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [], status: 'WALKOVER', winnerTeamId: 't2' },
      ],
    });
    expect(rowOf(rows, 't2')).toMatchObject({ wins: 1, losses: 0, played: 1 });
    expect(rowOf(rows, 't1')).toMatchObject({ wins: 0, losses: 1, played: 1 });
    // standings 只累加调用方传入的 games：本用例传空数组 → 局分/得分为 0；
    // 实际弃权补记由 dto/generate 的 walkoverGames 负责（见下方「弃权比分」用例）。
    expect(rowOf(rows, 't2')).toMatchObject({
      gamesWon: 0,
      gamesLost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
    });
  });

  it('客队弃权 / 主队胜：主队正确记胜', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [], status: 'WALKOVER', winnerTeamId: 't1' },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
    expect(rowOf(rows, 't1')).toMatchObject({ wins: 1, losses: 0, played: 1 });
  });

  it('普通比分比赛不受影响（FINISHED 仍按局分判胜负）', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        {
          homeTeamId: 't1',
          awayTeamId: 't2',
          games: [g(15, 9, 'home'), g(15, 9, 'home')],
          status: 'FINISHED',
          winnerTeamId: 't1',
        },
      ],
    });
    expect(rowOf(rows, 't1')).toMatchObject({
      wins: 1,
      losses: 0,
      played: 1,
      gamesWon: 2,
      gamesLost: 0,
      pointsFor: 30,
      pointsAgainst: 18,
    });
    expect(rowOf(rows, 't2')).toMatchObject({ wins: 0, losses: 1 });
  });

  it('混合场景：判负按 winnerTeamId、普通场按局分，名次正确', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        // t1 因对手弃权胜 t2
        { homeTeamId: 't1', awayTeamId: 't2', games: [], status: 'WALKOVER', winnerTeamId: 't1' },
        // t2 正常胜 t3
        {
          homeTeamId: 't2',
          awayTeamId: 't3',
          games: [g(15, 5, 'home'), g(15, 7, 'home')],
          status: 'FINISHED',
          winnerTeamId: 't2',
        },
        // t3 正常负 t1
        {
          homeTeamId: 't3',
          awayTeamId: 't1',
          games: [g(10, 15, 'away'), g(9, 15, 'away')],
          status: 'FINISHED',
          winnerTeamId: 't1',
        },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
    expect(rows[0]).toMatchObject({ wins: 2, losses: 0, played: 2 });
    expect(rows[1]).toMatchObject({ wins: 1, losses: 1, played: 2 });
  });
});

describe('WALKOVER 弃权比分计入净胜局/净胜分（BWF 惯例）', () => {
  const teams = ['t1', 't2', 't3'];
  const rowOf = (rows: ReturnType<typeof computeStandings>, teamId: string) =>
    rows.find((r) => r.teamId === teamId)!;

  it('BWF_15 弃权按 15-0 ×2 补记：净胜局高者排名靠前', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        // t1 因 t3 弃权获胜：补记 15-0 ×2（净胜局 +2、净胜分 +30）
        {
          homeTeamId: 't1',
          awayTeamId: 't3',
          games: walkoverGames(SCORING_RULES.BWF_15, true),
          status: 'WALKOVER',
          winnerTeamId: 't1',
        },
        // t2 正常 2:1 胜 t3：净胜局仅 +1
        {
          homeTeamId: 't2',
          awayTeamId: 't3',
          games: [g(15, 10, 'home'), g(13, 15, 'away'), g(15, 12, 'home')],
          status: 'FINISHED',
          winnerTeamId: 't2',
        },
      ],
    });
    expect(rowOf(rows, 't1')).toMatchObject({
      wins: 1,
      losses: 0,
      played: 1,
      gamesWon: 2,
      gamesLost: 0,
      pointsFor: 30,
      pointsAgainst: 0,
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
  });

  it('BWF_21 客队弃权按 21-0 ×2 补记：净胜局相同时按净胜分排序', () => {
    const rows = computeStandings({
      teamIds: teams,
      matches: [
        // t1 客队因 t3 弃权获胜：补记 0-21 ×2（净胜局 +2、净胜分 +42）
        {
          homeTeamId: 't3',
          awayTeamId: 't1',
          games: walkoverGames(SCORING_RULES.BWF_21, false),
          status: 'WALKOVER',
          winnerTeamId: 't1',
        },
        // t2 正常 2:0 胜 t3：净胜局同为 +2，但净胜分仅 +7
        {
          homeTeamId: 't2',
          awayTeamId: 't3',
          games: [g(21, 17, 'home'), g(21, 18, 'home')],
          status: 'FINISHED',
          winnerTeamId: 't2',
        },
      ],
    });
    expect(rowOf(rows, 't1')).toMatchObject({
      wins: 1,
      losses: 0,
      played: 1,
      gamesWon: 2,
      gamesLost: 0,
      pointsFor: 42,
      pointsAgainst: 0,
    });
    // t1、t2 胜场与净胜局均相同，t1 因净胜分 42 > 7 排第一
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
  });
});

describe('两队胜场相同时按相互交手排名', () => {
  it('胜场相同的两队，交手胜者排在前面（即使净胜局更少）', () => {
    // t1、t2 同为 2 胜：t1 赢过 t2；虽然 t2 净胜局 +3 高于 t1 的 0，t1 仍在前
    // t3、t4 同为 1 胜：t3 赢过 t4；虽然 t4 净胜局 -1 高于 t3 的 -2，t3 仍在前
    const rows = computeStandings({
      teamIds: ['t1', 't2', 't3', 't4'],
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [g(15, 14, 'home'), g(14, 15, 'away'), g(15, 14, 'home')] },
        { homeTeamId: 't1', awayTeamId: 't3', games: [g(15, 13, 'home'), g(14, 15, 'away'), g(15, 13, 'home')] },
        { homeTeamId: 't4', awayTeamId: 't1', games: [g(15, 10, 'home'), g(15, 10, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(15, 5, 'home'), g(15, 5, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't4', games: [g(15, 5, 'home'), g(15, 5, 'home')] },
        { homeTeamId: 't3', awayTeamId: 't4', games: [g(15, 14, 'home'), g(14, 15, 'away'), g(15, 14, 'home')] },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3', 't4']);
  });

  it('弃权判负的交手结果同样生效', () => {
    // t1 因 t2 弃权获胜（没有补记局分）：t1 净胜局 -1 低于 t2 的 +2，仍按交手结果排在前面
    const rows = computeStandings({
      teamIds: ['t1', 't2', 't3', 't4'],
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [], status: 'WALKOVER', winnerTeamId: 't1' },
        { homeTeamId: 't3', awayTeamId: 't1', games: [g(15, 0, 'home'), g(15, 0, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(15, 14, 'home'), g(14, 15, 'away'), g(15, 14, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't4', games: [g(15, 14, 'home'), g(14, 15, 'away'), g(15, 14, 'home')] },
        { homeTeamId: 't1', awayTeamId: 't4', games: [g(15, 14, 'home'), g(14, 15, 'away'), g(15, 14, 'home')] },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3', 't4']);
  });

  it('三队循环互胜时不按交手关系，仍按净胜局排序', () => {
    // t1 胜 t2、t2 胜 t3、t3 胜 t1，三队同为 1 胜：净胜局 t1 +1、t3 0、t2 -1
    const rows = computeStandings({
      teamIds: ['t1', 't2', 't3'],
      matches: [
        { homeTeamId: 't1', awayTeamId: 't2', games: [g(21, 5, 'home'), g(21, 5, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(21, 19, 'home'), g(19, 21, 'away'), g(21, 0, 'home')] },
        { homeTeamId: 't3', awayTeamId: 't1', games: [g(21, 0, 'home'), g(19, 21, 'away'), g(21, 19, 'home')] },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't3', 't2']);
  });

  it('同分的两队还没交手过时，按净胜局、净胜分排序', () => {
    const rows = computeStandings({
      teamIds: ['t1', 't2', 't3'],
      matches: [
        { homeTeamId: 't1', awayTeamId: 't3', games: [g(15, 5, 'home'), g(15, 5, 'home')] },
        { homeTeamId: 't2', awayTeamId: 't3', games: [g(15, 10, 'home'), g(15, 12, 'home')] },
      ],
    });
    expect(rows.map((r) => r.teamId)).toEqual(['t1', 't2', 't3']);
  });
});
