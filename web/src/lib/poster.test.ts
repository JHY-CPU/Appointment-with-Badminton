import { describe, expect, it } from 'vitest';
import { getPosterData } from './poster';
import type { MatchDTO, TournamentBundle } from '@/lib/tournament/dto';

const emptyScore = (games: MatchDTO['score']['games'] = []): MatchDTO['score'] => ({
  games,
  current: { a: 0, b: 0 },
  gamesWon: { home: 0, away: 0 },
  finished: false,
  winner: null,
  intervalDue: false,
});

function match(partial: Partial<MatchDTO>, games?: MatchDTO['score']['games']): MatchDTO {
  return {
    id: 'm',
    round: 1,
    matchIndex: 0,
    stage: 'GROUP',
    groupId: null,
    groupName: null,
    courtNo: null,
    homeTeamId: 'h',
    awayTeamId: 'a',
    homeName: '甲',
    awayName: '乙',
    winnerTeamId: null,
    nextMatchId: null,
    nextMatchSlot: null,
    updatedAt: '',
    status: 'READY',
    score: emptyScore(games),
    ...partial,
  };
}

function bundle(format: string, matches: MatchDTO[], ranking?: string[]): TournamentBundle {
  const standings = ranking
    ? [
        {
          groupId: null,
          name: '排名',
          rows: ranking.map((teamName, i) => ({
            teamId: `t${i}`,
            rank: i + 1,
            teamName,
            played: 0,
            wins: 0,
            losses: 0,
            gamesWon: 0,
            gamesLost: 0,
            pointsFor: 0,
            pointsAgainst: 0,
          })),
        },
      ]
    : [];
  return {
    tournament: {
      id: 't',
      name: '测试赛',
      description: '',
      type: 'SINGLES',
      format,
      rulesId: 'BWF_15',
      venue: '',
      courtCount: 1,
      maxPlayers: 16,
      groupCount: 2,
      advancePerGroup: 2,
      teamAName: 'A 队',
      teamBName: 'B 队',
      status: 'IN_PROGRESS',
      startDate: null,
      registrationDeadline: null,
      organizerId: 'u',
      organizerName: '组织者',
      createdAt: '',
    },
    registrations: [],
    registrationCount: 0,
    teams: [],
    groups: [],
    matches,
    standings,
    announcements: [],
  };
}

describe('赛果海报：冠军只在真正产生后才出现', () => {
  it('小组赛打完但淘汰赛还没生成：没有冠军', () => {
    const b = bundle(
      'GROUP_KNOCKOUT',
      [match({ id: 'g1', status: 'FINISHED', winnerTeamId: 'h' })],
      ['甲', '乙'],
    );
    expect(getPosterData(b, '单打')).toMatchObject({ champion: null, runnerUp: null, third: [] });
  });

  it('淘汰赛：决赛结束才有冠军，弃权判负的半决赛落败方也算季军', () => {
    const semis = [
      match({ id: 's1', stage: 'KNOCKOUT', status: 'FINISHED', winnerTeamId: 'h', homeName: '甲', awayName: '乙' }),
      match({ id: 's2', stage: 'KNOCKOUT', status: 'WALKOVER', winnerTeamId: 'a', homeName: '丙', awayName: '丁' }),
    ];
    const pendingFinal = match({ id: 'f', stage: 'KNOCKOUT', round: 2, homeName: '甲', awayName: '丁' });
    // 决赛还没打：季军已知，但没有冠军
    expect(getPosterData(bundle('KNOCKOUT', [...semis, pendingFinal]), '单打')).toMatchObject({
      champion: null,
      third: ['乙', '丙'],
    });
    const final = match(
      { id: 'f', stage: 'KNOCKOUT', round: 2, status: 'FINISHED', winnerTeamId: 'a', homeName: '甲', awayName: '丁' },
      [
        { a: 15, b: 21, winner: 'away' },
        { a: 10, b: 21, winner: 'away' },
      ],
    );
    expect(getPosterData(bundle('KNOCKOUT', [...semis, final]), '单打')).toMatchObject({
      champion: '丁',
      runnerUp: '甲',
      third: ['乙', '丙'],
      finalScore: '15-21  10-21',
    });
  });

  it('单循环：全部比赛结束才按最终排名定冠军', () => {
    const ranking = ['甲', '乙', '丙'];
    const played = match({ id: '1', status: 'FINISHED', winnerTeamId: 'h' });
    const unplayed = match({ id: '2' });
    expect(getPosterData(bundle('ROUND_ROBIN', [played, unplayed], ranking), '单打').champion).toBeNull();
    const walkover = match({ id: '2', status: 'WALKOVER', winnerTeamId: 'a' });
    expect(getPosterData(bundle('ROUND_ROBIN', [played, walkover], ranking), '单打')).toMatchObject({
      champion: '甲',
      runnerUp: '乙',
      third: ['丙'],
    });
  });

  it('团体赛：先拿到 3 胜才夺冠，2:1 领先时不算', () => {
    const twoOne = [
      match({ id: '1', stage: 'TEAM', status: 'FINISHED', winnerTeamId: 'h' }),
      match({ id: '2', stage: 'TEAM', status: 'FINISHED', winnerTeamId: 'h' }),
      match({ id: '3', stage: 'TEAM', status: 'WALKOVER', winnerTeamId: 'a' }),
      match({ id: '4', stage: 'TEAM' }),
      match({ id: '5', stage: 'TEAM', status: 'PENDING' }),
    ];
    expect(getPosterData(bundle('TEAM', twoOne), '团体').champion).toBeNull();
    const won = [
      ...twoOne.slice(0, 3),
      match({ id: '4', stage: 'TEAM', status: 'FINISHED', winnerTeamId: 'h' }),
      twoOne[4],
    ];
    expect(getPosterData(bundle('TEAM', won), '团体')).toMatchObject({
      champion: 'A 队',
      runnerUp: 'B 队',
      finalScore: '3 : 1',
    });
  });
});
