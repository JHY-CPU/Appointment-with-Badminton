import { ok, fail } from '@/lib/api';
import { loadLiveBundle } from '@/lib/tournament/dto';

type Params = { params: Promise<{ id: string }> };

/** 公开比分墙数据（免登录，轮询用）。只查比赛与分组积分，不加载报名名单等用不到的数据 */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const bundle = await loadLiveBundle(id);
  if (!bundle) return fail('赛事不存在', 404);

  const { matches, standings, tournament } = bundle;
  return ok({
    tournament: {
      id: tournament.id,
      name: tournament.name,
      type: tournament.type,
      format: tournament.format,
      status: tournament.status,
      venue: tournament.venue,
      courtCount: tournament.courtCount,
      rulesId: tournament.rulesId,
      teamAName: tournament.teamAName,
      teamBName: tournament.teamBName,
    },
    inProgress: matches.filter((m) => m.status === 'IN_PROGRESS'),
    upcoming: matches.filter((m) => m.status === 'READY').slice(0, 12),
    recentFinished: matches
      .filter((m) => m.status === 'FINISHED' || m.status === 'WALKOVER')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 12),
    standings,
    knockout: matches.filter((m) => m.stage === 'KNOCKOUT'),
    teamMatches: matches.filter((m) => m.stage === 'TEAM'),
  });
}
