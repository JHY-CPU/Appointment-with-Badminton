import type { GroupStandingsDTO } from '@/lib/tournament/dto';

export function StandingsTable({ standings }: { standings: GroupStandingsDTO[] }) {
  if (standings.length === 0) {
    return <p className="text-sm text-muted">暂无排名数据</p>;
  }
  return (
    <div className="space-y-6">
      {standings.map((g) => (
        <div key={g.groupId ?? 'all'}>
          {g.groupId && (
            <div className="mb-2 flex items-center gap-2">
              <span className="clip-corner-sm bg-surface-muted px-2 py-0.5 font-numeric text-xs font-black text-volt">
                Group {g.name}
              </span>
              <span className="text-sm font-bold text-content">{g.name} 组排名</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-edge text-left text-xs font-bold text-muted">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">队伍</th>
                  <th className="py-2 pr-3">赛</th>
                  <th className="py-2 pr-3">胜</th>
                  <th className="py-2 pr-3">负</th>
                  <th className="py-2 pr-3">局分</th>
                  <th className="py-2 pr-3">净胜局</th>
                  <th className="py-2">净胜分</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((row) => (
                  <tr
                    key={row.teamId}
                    className={`border-b border-edge/50 ${row.rank === 1 ? 'bg-volt/[0.06]' : ''}`}
                  >
                    <td
                      className={`py-2 pr-3 font-numeric font-black ${row.rank === 1 ? 'text-volt' : 'text-muted'}`}
                    >
                      {row.rank}
                    </td>
                    <td className="py-2 pr-3 font-bold text-content">{row.teamName}</td>
                    <td className="py-2 pr-3 font-numeric text-subtle">{row.played}</td>
                    <td className="py-2 pr-3 font-numeric font-bold text-volt">{row.wins}</td>
                    <td className="py-2 pr-3 font-numeric text-subtle">{row.losses}</td>
                    <td className="py-2 pr-3 font-numeric text-subtle">
                      {row.gamesWon}-{row.gamesLost}
                    </td>
                    <td className="py-2 pr-3 font-numeric text-subtle">{row.gamesWon - row.gamesLost}</td>
                    <td className="py-2 font-numeric text-subtle">{row.pointsFor - row.pointsAgainst}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <p className="text-xs font-semibold text-muted">
        排名规则：胜场 → 两队同胜场时看相互交手 → 净胜局 → 净胜分
      </p>
    </div>
  );
}
