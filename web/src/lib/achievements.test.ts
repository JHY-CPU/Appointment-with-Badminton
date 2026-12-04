import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  longestWinStreak,
  type AchievementInput,
  type StreakMatchInput,
} from './achievements';

const ZERO: AchievementInput = {
  played: 0,
  wins: 0,
  losses: 0,
  longestWinStreak: 0,
  bookingCount: 0,
  analysisDoneCount: 0,
  meetupJoinCount: 0,
};

function input(overrides: Partial<AchievementInput> = {}): AchievementInput {
  return { ...ZERO, ...overrides };
}

type TeamSide = NonNullable<StreakMatchInput['homeTeam']>;

function team(id: string, player1Id: string | null, player2Id: string | null = null): TeamSide {
  return { id, player1Id, player2Id };
}

function match(
  winnerTeamId: string | null,
  homeTeam: TeamSide,
  awayTeam: TeamSide,
): StreakMatchInput {
  return { winnerTeamId, homeTeam, awayTeam };
}

// 常用对阵：u1 在主队，o1 在客队
const HOME = team('t-home', 'u1');
const AWAY = team('t-away', 'o1');

describe('成就徽章纯计算 evaluateAchievements', () => {
  it('0 数据时不点亮任何徽章，且回显全部徽章定义与统计', () => {
    const result = evaluateAchievements(input());
    expect(result.earnedCodes).toEqual([]);
    expect(result.all).toHaveLength(ACHIEVEMENTS.length);
    expect(result.all.length).toBeGreaterThanOrEqual(6);
    expect(result.stats).toEqual(ZERO);
    // 每枚徽章都具备 code/name/icon/desc/条件 五要素
    for (const def of result.all) {
      expect(def.code).toBeTruthy();
      expect(def.name).toBeTruthy();
      expect(def.icon).toBeTruthy();
      expect(def.desc).toBeTruthy();
      expect(def.condition).toBeTruthy();
    }
  });

  it('首胜在 wins=1 时点亮，wins=0 不点亮', () => {
    expect(evaluateAchievements(input({ wins: 0 })).earnedCodes).not.toContain('first_win');
    expect(evaluateAchievements(input({ wins: 1 })).earnedCodes).toContain('first_win');
  });

  it('十战在 played=10 时点亮，played=9 不点亮', () => {
    expect(evaluateAchievements(input({ played: 9, wins: 3 })).earnedCodes).not.toContain(
      'ten_matches',
    );
    expect(evaluateAchievements(input({ played: 10, wins: 3 })).earnedCodes).toContain(
      'ten_matches',
    );
  });

  it('连胜徽章按 3/5 场两个阈值分别点亮', () => {
    const three = evaluateAchievements(input({ longestWinStreak: 3 })).earnedCodes;
    expect(three).toContain('streak_3');
    expect(three).not.toContain('streak_5');

    const five = evaluateAchievements(input({ longestWinStreak: 5 })).earnedCodes;
    expect(five).toContain('streak_3');
    expect(five).toContain('streak_5');
  });

  it('预约/分析/约球徽章按次数阈值点亮（9/2/4 不达标，10/3/5 达标）', () => {
    const below = evaluateAchievements(
      input({ bookingCount: 9, analysisDoneCount: 2, meetupJoinCount: 4 }),
    ).earnedCodes;
    expect(below).not.toContain('booking_10');
    expect(below).not.toContain('analyst_3');
    expect(below).not.toContain('meetup_5');

    const at = evaluateAchievements(
      input({ bookingCount: 10, analysisDoneCount: 3, meetupJoinCount: 5 }),
    ).earnedCodes;
    expect(at).toContain('booking_10');
    expect(at).toContain('analyst_3');
    expect(at).toContain('meetup_5');
  });

  it('全部达标时点亮全部徽章', () => {
    const result = evaluateAchievements(
      input({
        played: 30,
        wins: 20,
        losses: 10,
        longestWinStreak: 6,
        bookingCount: 12,
        analysisDoneCount: 4,
        meetupJoinCount: 8,
      }),
    );
    expect(result.earnedCodes.sort()).toEqual(ACHIEVEMENTS.map((a) => a.code).sort());
  });
});

describe('最长连胜纯计算 longestWinStreak', () => {
  it('空比赛列表 / 不含本人的比赛均为 0 连胜', () => {
    expect(longestWinStreak([], 'u1')).toBe(0);
    expect(
      longestWinStreak([match('t-x', team('t-x', 'x1'), team('t-y', 'y1'))], 'u1'),
    ).toBe(0);
  });

  it('连胜被失利中断后重新累计，取历史最大值（胜胜负胜胜胜 → 3）', () => {
    const matches = [
      match('t-home', HOME, AWAY), // 胜
      match('t-home', HOME, AWAY), // 胜
      match('t-away', HOME, AWAY), // 负（中断）
      match('t-home', HOME, AWAY), // 胜
      match('t-home', HOME, AWAY), // 胜
      match('t-home', HOME, AWAY), // 胜
    ];
    expect(longestWinStreak(matches, 'u1')).toBe(3);
  });

  it('双打：所在队伍获胜即计入本人连胜（本人是 player2 也算）', () => {
    const doublesMe = team('t1', 'mate', 'u1');
    const doublesOpp = team('t2', 'o1', 'o2');
    const matches = [match('t1', doublesMe, doublesOpp), match('t1', doublesMe, doublesOpp)];
    expect(longestWinStreak(matches, 'u1')).toBe(2);
    // 队友不在连胜统计里（不是本用户）
    expect(longestWinStreak(matches, 'mate')).toBe(2);
    expect(longestWinStreak(matches, 'o1')).toBe(0);
  });

  it('弃权（WALKOVER）以 winnerTeamId 判定胜方并计入连胜', () => {
    // 弃权场同样是「已判定胜方」的比赛：我方胜 → 连胜 +1
    const walkoverWin = match('t-home', HOME, AWAY);
    expect(longestWinStreak([walkoverWin, walkoverWin], 'u1')).toBe(2);
    // 我方弃权负 → 中断
    expect(
      longestWinStreak([walkoverWin, match('t-away', HOME, AWAY), walkoverWin], 'u1'),
    ).toBe(1);
  });
});
