import Link from 'next/link';
import type { Metadata } from 'next';
import {
  getLeaderboard,
  computeSinglesRanking,
  computePairsRanking,
  computeTeamRanking,
  type RankingRow,
} from '@/lib/leaderboard';
import { Card, Empty, SectionHeader } from '@/components/ui';
import { Icon } from '@/components/icons';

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
    // 积分榜带用户昵称等个人信息，不进搜索引擎
    robots: { index: false, follow: true },
    openGraph: {
      type: 'website',
      siteName: '羽你有约 · Campus Badminton',
      locale: 'zh_CN',
      title,
      description: meta.desc,
    },
  };
}

function PodiumCard({ row, rank }: { row: RankingRow; rank: number }) {
  const names = row.linkUserIds.length === 1 ? <Link href={`/users/${row.linkUserIds[0]}`} className="hover:underline">{row.name}</Link> : row.name;
  return <div className={`rank-feature rank-feature-${rank}`}>
    <div className="flex items-center justify-between"><span className="rank-position">{rank.toString().padStart(2, '0')}</span><Icon name="trophy" size={25} /></div>
    <h2 className="mt-6 break-words text-xl font-semibold">{names}</h2>
    <div className="mt-2 flex items-baseline gap-2"><strong className="font-numeric text-3xl font-semibold">{row.wins}</strong><span className="text-sm">胜场</span></div>
    <p className="mt-4 border-t border-current/15 pt-4 text-xs">{row.played} 场比赛<span className="mx-3">·</span>胜率 {row.winRate}%</p>
  </div>;
}

function RankTable({ rows, board, startRank }: { rows: RankingRow[]; board: string; startRank: number }) {
  return (
    <Card className="!p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-edge text-left text-xs font-bold text-muted">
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
                  <span className="font-bold text-content">
                    {row.name.split(' / ').map((n, j) => (
                      <span key={j}>
                        {j > 0 && <span className="text-muted"> / </span>}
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
                  <span className="font-bold text-content">{row.name}</span>
                ) : (
                  <Link href={`/users/${row.linkUserIds[0]}`} className="font-bold text-content hover:text-volt">
                    {row.name}
                  </Link>
                );
              return (
                <tr key={row.key} className="border-b border-edge/50">
                  <td className="py-2.5 pr-3 pl-5 font-numeric font-semibold text-muted">{rank}</td>
                  <td className="py-2.5 pr-3">{nameCell}</td>
                  <td className="py-2.5 pr-3 font-numeric font-bold text-volt">{row.wins}</td>
                  <td className="py-2.5 pr-3 font-numeric text-subtle">{row.losses}</td>
                  <td className="py-2.5 pr-3 font-numeric text-subtle">{row.played}</td>
                  {board === 'all' && (
                    <td className="py-2.5 pr-3 font-numeric text-subtle">
                      {row.gamesWon}-{row.gamesLost}
                    </td>
                  )}
                  <td className="py-2.5 font-numeric text-subtle">{row.winRate}%</td>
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
          : await getLeaderboard(50);

  const meta = BOARDS.find((b) => b.key === board)!;
  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="space-y-8">
      <div className="page-heading">
        <div>
          <h1 >校园积分榜</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-subtle">{meta.desc}</p>
        </div>
        <Link
          href="/share/leaderboard"
          className="button-link button-secondary"
          title="生成可分享的积分榜图片"
        >
          <Icon name="file" size={16} />分享总榜
        </Link>
      </div>

      {/* 榜单 tabs */}
      <div className="event-filter">
        {BOARDS.map((b) => (
          <Link
            key={b.key}
            href={`/leaderboard?board=${b.key}`}
            className={b.key === board ? 'is-active' : ''}
            aria-current={b.key === board ? 'page' : undefined}
          >
            {b.zh}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty>还没有完赛数据——去组织一场比赛吧！</Empty>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {top3.map((row, i) => (
              <PodiumCard key={row.key} row={row} rank={i + 1} />
            ))}
          </div>

          {rest.length > 0 && (
            <section>
              <SectionHeader en="Full Ranking" zh="完整排名" />
              <RankTable rows={rest} board={board} startRank={4} />
            </section>
          )}
          {rest.length === 0 && rows.length <= 3 && (
            <p className="text-center font-numeric text-xs text-muted">
              目前共 {rows.length} 位上榜
            </p>
          )}
        </>
      )}
    </div>
  );
}
