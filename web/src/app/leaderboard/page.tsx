import Link from 'next/link';
import type { Metadata } from 'next';
import {
  computeLeaderboard,
  computeSinglesRanking,
  computePairsRanking,
  computeTeamRanking,
  type RankingRow,
} from '@/lib/leaderboard';
import { Card, Empty, SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

const BOARDS = [
  { key: 'all', en: 'Overall', zh: '总榜', desc: '全部赛事 · 个人累计（双打获胜计入双人）· 胜场 → 净胜局 → 净胜分' },
  { key: 'singles', en: 'Singles', zh: '单打榜', desc: '只统计 1 对 1 的比赛（含团体赛中的单打场）' },
  { key: 'pairs', en: 'Doubles Pairs', zh: '双打组合榜', desc: '以「组合」为单位统计 2 对 2 的比赛——同样的两人搭档越多，组合积分越高' },
  { key: 'teams', en: 'Teams', zh: '团体榜', desc: '团体对抗赛中的代表队战绩（同队名跨赛事合并），参考世界羽联团体排名' },
] as const;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ board?: string }>;
}): Promise<Metadata> {
  const { board: boardParam } = await searchParams;
  const board = BOARDS.some((b) => b.key === boardParam) ? boardParam! : 'all';
  const meta = BOARDS.find((b) => b.key === board)!;
  const title = board === 'all' ? '积分榜 · 羽你有约' : `${meta.zh} · 积分榜 · 羽你有约`;
  return {
    title: { absolute: title },
    description: `${meta.desc} —— 羽你有约校园羽毛球积分榜，看清每位球友的胜场、胜率与排名。`,
    openGraph: {
      type: 'website',
      siteName: '羽你有约 · Campus Badminton',
      locale: 'zh_CN',
      title,
      description: meta.desc,
    },
  };
}

const PODIUM_STYLES = [
  { medal: '🥇', color: 'text-volt', border: 'border-volt/60', bg: 'bg-volt/[0.08]' },
  { medal: '🥈', color: 'text-flash', border: 'border-flash/50', bg: 'bg-flash/[0.06]' },
  { medal: '🥉', color: 'text-amber-300', border: 'border-amber-400/40', bg: 'bg-amber-400/[0.06]' },
];

function PodiumCard({ row, style, rank }: { row: RankingRow; style: (typeof PODIUM_STYLES)[number]; rank: number }) {
  const names = row.linkUserIds.length > 1 ? row.name : (
    <Link href={`/users/${row.linkUserIds[0]}`} className="hover:text-volt">{row.name}</Link>
  );
  return (
    <div className={`clip-corner border ${style.border} ${style.bg} p-5 text-center transition-transform hover:-translate-y-1`}>
      <div className="text-3xl">{style.medal}</div>
      <div className={`mt-2 font-mono text-4xl font-black tabular-nums ${style.color}`}>{row.wins}</div>
      <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">Wins</div>
      <div className="mt-3 text-lg font-black text-white">{names}</div>
      <div className="mt-1 font-mono text-xs text-slate-500">
        {row.played} 战 · 胜率 {row.winRate}%
      </div>
      <div className="mt-1 font-mono text-[10px] uppercase tracking-widest text-slate-600">
        Rank #{rank}
      </div>
    </div>
  );
}

function RankTable({ rows, board, startRank }: { rows: RankingRow[]; board: string; startRank: number }) {
  return (
    <Card className="!p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-edge text-left text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
              <th className="py-3 pr-3 pl-5">#</th>
              <th className="py-3 pr-3">{board === 'pairs' ? '组合' : board === 'teams' ? '代表队' : '选手'}</th>
              <th className="py-3 pr-3">胜</th>
              <th className="py-3 pr-3">负</th>
              <th className="py-3 pr-3">总场次</th>
              {board === 'all' && <th className="py-3 pr-3">局分</th>}
              <th className="py-3">胜率</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const rank = startRank + i;
              const nameCell =
                board === 'pairs' ? (
                  <span className="font-bold text-white">
                    {row.name.split(' / ').map((n, j) => (
                      <span key={j}>
                        {j > 0 && <span className="text-slate-500"> / </span>}
                        {row.linkUserIds[j] ? (
                          <Link href={`/users/${row.linkUserIds[j]}`} className="hover:text-volt">
                            {n}
                          </Link>
                        ) : (
                          n
                        )}
                      </span>
                    ))}
                  </span>
                ) : board === 'teams' ? (
                  <span className="font-bold text-white">{row.name}</span>
                ) : (
                  <Link href={`/users/${row.linkUserIds[0]}`} className="font-bold text-white hover:text-volt">
                    {row.name}
                  </Link>
                );
              return (
                <tr key={row.key} className="border-b border-edge/50">
                  <td className="py-2.5 pr-3 pl-5 font-mono font-black text-slate-500">{rank}</td>
                  <td className="py-2.5 pr-3">{nameCell}</td>
                  <td className="py-2.5 pr-3 font-mono font-bold text-volt">{row.wins}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">{row.losses}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">{row.played}</td>
                  {board === 'all' && (
                    <td className="py-2.5 pr-3 font-mono text-slate-400">
                      {row.gamesWon}-{row.gamesLost}
                    </td>
                  )}
                  <td className="py-2.5 font-mono text-slate-400">{row.winRate}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ board?: string }>;
}) {
  const { board: boardParam } = await searchParams;
  const board = BOARDS.some((b) => b.key === boardParam) ? boardParam! : 'all';

  const rows =
    board === 'singles'
      ? await computeSinglesRanking(50)
      : board === 'pairs'
        ? await computePairsRanking(50)
        : board === 'teams'
          ? await computeTeamRanking(50)
          : await computeLeaderboard(50);

  const meta = BOARDS.find((b) => b.key === board)!;
  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Leaderboard</p>
          <h1 className="mt-1 text-2xl font-black text-white">积分榜</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">{meta.desc}</p>
        </div>
        <Link
          href="/share/leaderboard"
          className="clip-corner-sm border border-volt/50 bg-volt/10 px-4 py-2 text-xs font-bold text-volt transition-colors hover:bg-volt/20"
          title="生成可分享的积分榜图片"
        >
          🖼 分享榜单
        </Link>
      </div>

      {/* 榜单 tabs */}
      <div className="flex flex-wrap gap-2">
        {BOARDS.map((b) => (
          <Link
            key={b.key}
            href={`/leaderboard?board=${b.key}`}
            className={`clip-corner-sm px-3.5 py-1.5 text-xs font-bold transition-all ${
              b.key === board
                ? 'bg-volt text-volt-ink'
                : 'border border-edge bg-panel text-slate-400 hover:border-volt/50 hover:text-volt'
            }`}
          >
            {b.zh}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty>还没有完赛数据——去组织一场比赛吧！</Empty>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3 max-w-3xl">
            {top3.map((row, i) => (
              <PodiumCard key={row.key} row={row} style={PODIUM_STYLES[i]} rank={i + 1} />
            ))}
          </div>

          {rest.length > 0 && (
            <section>
              <SectionHeader en="Full Ranking" zh="完整排名" />
              <RankTable rows={rest} board={board} startRank={4} />
            </section>
          )}
          {rest.length === 0 && rows.length <= 3 && (
            <p className="text-center font-mono text-xs text-slate-600">
              目前共 {rows.length} 位上榜
            </p>
          )}
        </>
      )}
    </div>
  );
}
