import { describe, expect, it } from 'vitest';
import { walkoverGames } from './walkover';
import { SCORING_RULES } from './rules';

describe('弃权比分 walkoverGames（按规则常规比分口径）', () => {
  it('BWF_15 主队弃权胜：15-0 × 2 局', () => {
    expect(walkoverGames(SCORING_RULES.BWF_15, true)).toEqual([
      { a: 15, b: 0, winner: 'home' },
      { a: 15, b: 0, winner: 'home' },
    ]);
  });

  it('BWF_15 客队弃权胜：0-15 × 2 局（镜像）', () => {
    expect(walkoverGames(SCORING_RULES.BWF_15, false)).toEqual([
      { a: 0, b: 15, winner: 'away' },
      { a: 0, b: 15, winner: 'away' },
    ]);
  });

  it('BWF_21 主/客队弃权胜：21-0 × 2 局', () => {
    expect(walkoverGames(SCORING_RULES.BWF_21, true)).toEqual([
      { a: 21, b: 0, winner: 'home' },
      { a: 21, b: 0, winner: 'home' },
    ]);
    expect(walkoverGames(SCORING_RULES.BWF_21, false)).toEqual([
      { a: 0, b: 21, winner: 'away' },
      { a: 0, b: 21, winner: 'away' },
    ]);
  });

  it('局数取规则的 gamesToWin（三局两胜 = 2 局，弃权无需打满三局）', () => {
    for (const rules of Object.values(SCORING_RULES)) {
      const games = walkoverGames(rules, true);
      expect(games).toHaveLength(rules.gamesToWin);
      expect(games.every((g) => g.a === rules.pointsPerGame && g.b === 0)).toBe(true);
    }
  });
});
