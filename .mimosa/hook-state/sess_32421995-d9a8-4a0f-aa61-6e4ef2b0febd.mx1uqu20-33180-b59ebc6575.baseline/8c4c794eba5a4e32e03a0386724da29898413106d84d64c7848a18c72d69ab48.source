import type { GroupStandingsDTO } from '@/lib/tournament/dto';

export function StandingsTable({ standings }: { standings: GroupStandingsDTO[] }) {
  if (standings.length === 0) {
    return <p className="text-sm text-slate-500">暂无排名数据</p>;
  }
  return (
    <div className="space-y-6">
      {standings.map((g) => (
        <div key={g.groupId ?? 'all'}>
          {g.groupId && (
            <div className="mb-2 flex items-center gap-2">
              <span className="clip-corner-sm bg-white/5 px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-[0.3em] text-volt">
                Group {g.name}
              </span>
              <span className="text-sm font-bold text-white">{g.name} 组排名</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-edge text-left text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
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
                      className={`py-2 pr-3 font-mono font-black ${row.rank === 1 ? 'text-volt' : 'text-slate-500'}`}
                    >
                      {row.rank}
                    </td>
                    <td className="py-2 pr-3 font-bold text-white">{row.teamName}</td>
                    <td className="py-2 pr-3 font-mono text-slate-400">{row.played}</td>
                    <td className="py-2 pr-3 font-mono font-bold text-volt">{row.wins}</td>
                    <td className="py-2 pr-3 font-mono text-slate-400">{row.losses}</td>
                    <td className="py-2 pr-3 font-mono text-slate-400">
                      {row.gamesWon}-{row.gamesLost}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-400">{row.gamesWon - row.gamesLost}</td>
                    <td className="py-2 font-mono text-slate-400">{row.pointsFor - row.pointsAgainst}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-600">
        排名规则：胜场 → 净胜局 → 净胜分
      </p>
    </div>
  );
}
