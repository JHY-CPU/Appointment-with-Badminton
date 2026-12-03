import { describe, expect, it } from 'vitest';
import { applyGameStats, type GameStatRow } from './leaderboard';
import { walkoverGames } from './scoring/walkover';
import { SCORING_RULES } from './scoring/rules';
import type { CompletedGame } from './scoring/engine';

function blank(): GameStatRow {
  return { wins: 0, losses: 0, played: 0, gamesWon: 0, gamesLost: 0, pointsFor: 0, pointsAgainst: 0 };
}

function statsFor(ids: string[]): Map<string, GameStatRow> {
  return new Map(ids.map((id) => [id, blank()]));
}

// 主队 15-9 赢第一局，第二局 12-15 输：主队局分 1-1、得分 27-24
const games: CompletedGame[] = [
  { a: 15, b: 9, winner: 'home' },
  { a: 12, b: 15, winner: 'away' },
];

describe('积分榜局分累加 applyGameStats', () => {
  it('双打两人各记一份局分与得分，不生成 Team.id 幽灵 key', () => {
    const stats = statsFor(['p1', 'p2', 'p3', 'p4']);
    applyGameStats(stats, ['p1', 'p2'], games, 'home');
    for (const id of ['p1', 'p2']) {
      expect(stats.get(id)).toMatchObject({
        gamesWon: 1,
        gamesLost: 1,
        pointsFor: 27,
        pointsAgainst: 24,
      });
    }
    expect([...stats.keys()]).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(stats.get('p3')).toMatchObject({ gamesWon: 0, pointsFor: 0 });
  });

  it('客队按镜像累加', () => {
    const stats = statsFor(['a1', 'a2']);
    applyGameStats(stats, ['a1', 'a2'], games, 'away');
    for (const id of ['a1', 'a2']) {
      expect(stats.get(id)).toMatchObject({
        gamesWon: 1,
        gamesLost: 1,
        pointsFor: 24,
        pointsAgainst: 27,
      });
    }
  });

  it('stats 中不存在的 id 跳过（某侧 Team 缺失时不报错、不产生统计行）', () => {
    const stats = statsFor(['p1']);
    expect(() => applyGameStats(stats, ['ghost'], games, 'home')).not.toThrow();
    expect(stats.has('ghost')).toBe(false);
    expect(stats.size).toBe(1);
  });

  it('单打只累加一份', () => {
    const stats = statsFor(['solo']);
    applyGameStats(stats, ['solo'], [{ a: 15, b: 5, winner: 'home' }], 'home');
    expect(stats.get('solo')).toMatchObject({
      gamesWon: 1,
      gamesLost: 0,
      pointsFor: 15,
      pointsAgainst: 5,
    });
  });

  it('弃权 sweep：胜方按规则常规比分累加局分/得分（BWF_15 → 15-0 ×2）', () => {
    const stats = statsFor(['p1', 'p2', 'p3', 'p4']);
    const games = walkoverGames(SCORING_RULES.BWF_15, true);
    applyGameStats(stats, ['p1', 'p2'], games, 'home');
    applyGameStats(stats, ['p3', 'p4'], games, 'away');
    for (const id of ['p1', 'p2']) {
      expect(stats.get(id)).toMatchObject({
        gamesWon: 2,
        gamesLost: 0,
        pointsFor: 30,
        pointsAgainst: 0,
      });
    }
    for (const id of ['p3', 'p4']) {
      expect(stats.get(id)).toMatchObject({
        gamesWon: 0,
        gamesLost: 2,
        pointsFor: 0,
        pointsAgainst: 30,
      });
    }
  });

  it('弃权 sweep：BWF_21 胜方按 21-0 ×2 累加（客队胜镜像）', () => {
    const stats = statsFor(['p1', 'p2']);
    const games = walkoverGames(SCORING_RULES.BWF_21, false);
    applyGameStats(stats, ['p1', 'p2'], games, 'away');
    for (const id of ['p1', 'p2']) {
      expect(stats.get(id)).toMatchObject({
        gamesWon: 2,
        gamesLost: 0,
        pointsFor: 42,
        pointsAgainst: 0,
      });
    }
  });
});
