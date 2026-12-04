import { describe, expect, it } from 'vitest';
import { aggregateH2H, type H2HMatchInput, type H2HPlayerRef, type H2HTeamRef } from './h2h';

function player(id: string, name: string): H2HPlayerRef {
  return { id, name };
}

function team(
  id: string,
  name: string,
  player1: H2HPlayerRef | null,
  player2: H2HPlayerRef | null = null,
): H2HTeamRef {
  return { id, name, player1, player2 };
}

function match(
  homeTeam: H2HTeamRef,
  awayTeam: H2HTeamRef,
  winnerTeamId: string | null,
  playedAt: string,
): H2HMatchInput {
  return { homeTeam, awayTeam, winnerTeamId, playedAt };
}

// 我（u1）在「我方」，对手 o1 在「对面」
const ME = player('u1', '我');
const OPP = player('o1', '老王');
const HOME = team('t-home', '我方', ME);
const AWAY = team('t-away', '对面', OPP);

describe('H2H 交手记录聚合 aggregateH2H', () => {
  it('无比赛记录时返回空数组', () => {
    expect(aggregateH2H([], 'u1')).toEqual([]);
  });

  it('单打：同一对手一胜一负累计，最近交手取最新日期', () => {
    const rows = aggregateH2H(
      [
        match(HOME, AWAY, 't-home', '2026-03-01T10:00:00.000Z'), // 我胜
        match(HOME, AWAY, 't-away', '2026-04-02T10:00:00.000Z'), // 我负
      ],
      'u1',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      opponentId: 'o1',
      name: '老王',
      wins: 1,
      losses: 1,
      played: 2,
      lastPlayed: '2026-04-02T10:00:00.000Z',
      lastOpponentName: '老王',
      lastTeamName: '对面',
    });
  });

  it('双打：对手两人各记一场（用户视角 W-L），队友不计入对手', () => {
    const myTeam = team('t1', '我方', ME, player('u2', '队友'));
    const oppTeam = team('t2', '对手队', player('o1', '甲'), player('o2', '乙'));
    const rows = aggregateH2H([match(myTeam, oppTeam, 't1', '2026-05-01T10:00:00.000Z')], 'u1');

    expect(rows.map((r) => r.opponentId).sort()).toEqual(['o1', 'o2']);
    for (const row of rows) {
      expect(row).toMatchObject({ wins: 1, losses: 0, played: 1 });
    }
    expect(rows.map((r) => r.opponentId)).not.toContain('u2');
  });

  it('弃权/判负场次同样按 winnerTeamId 计入胜负', () => {
    // 我方弃权（对手胜）→ 用户视角记负
    const loseRows = aggregateH2H(
      [match(HOME, AWAY, 't-away', '2026-05-02T10:00:00.000Z')],
      'u1',
    );
    expect(loseRows[0]).toMatchObject({ wins: 0, losses: 1, played: 1 });

    // 对手弃权（我方胜）→ 用户视角记胜
    const winRows = aggregateH2H(
      [match(HOME, AWAY, 't-home', '2026-05-03T10:00:00.000Z')],
      'u1',
    );
    expect(winRows[0]).toMatchObject({ wins: 1, losses: 0, played: 1 });
  });

  it('排序：总交手场次降序，同场次再按最近交手时间降序', () => {
    const o1 = player('o1', '甲');
    const o2 = player('o2', '乙');
    const o3 = player('o3', '丙');
    const team1 = team('t1', '队1', o1);
    const team2 = team('t2', '队2', o2);
    const team3 = team('t3', '队3', o3);

    const rows = aggregateH2H(
      [
        match(HOME, team1, 't-home', '2026-03-01T10:00:00.000Z'), // o1 第一次：我胜
        match(HOME, team2, 't-home', '2026-05-03T10:00:00.000Z'), // o2：我胜
        match(HOME, team3, 't3', '2026-04-02T10:00:00.000Z'), // o3：我负（对手胜）
        match(HOME, team1, 't1', '2026-03-05T10:00:00.000Z'), // o1 第二次：我负
      ],
      'u1',
    );

    expect(rows.map((r) => r.opponentId)).toEqual(['o1', 'o2', 'o3']);
    expect(rows[0].played).toBe(2);
    expect(rows[1].played).toBe(1);
  });

  it('忽略不含该用户的比赛、无胜方或胜方不属于任何一侧的异常比赛', () => {
    const other = match(
      team('tx', '无关队', player('x1', 'X')),
      team('ty', '另一队', player('y1', 'Y')),
      'tx',
      '2026-05-01T10:00:00.000Z',
    );
    const noWinner = match(HOME, AWAY, null, '2026-05-02T10:00:00.000Z');
    const badWinner = match(HOME, AWAY, 't-ghost', '2026-05-03T10:00:00.000Z');

    expect(aggregateH2H([other, noWinner, badWinner], 'u1')).toEqual([]);
  });

  it('对手改名/换队时，姓名与队伍名取最近一次交手；乱序输入也按日期取最新', () => {
    const renamed = player('o1', '王老师');
    const newTeam = team('t-new', '新队名', renamed);
    const rows = aggregateH2H(
      [
        // 故意把较新的比赛放在前面，验证不依赖输入顺序
        match(HOME, newTeam, 't-home', '2026-06-10T10:00:00.000Z'),
        match(HOME, AWAY, 't-away', '2026-02-01T10:00:00.000Z'),
      ],
      'u1',
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      opponentId: 'o1',
      name: '王老师',
      lastOpponentName: '王老师',
      lastTeamName: '新队名',
      lastPlayed: '2026-06-10T10:00:00.000Z',
      wins: 1,
      losses: 1,
      played: 2,
    });
  });
});
