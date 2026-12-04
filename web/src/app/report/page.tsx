import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { computeSemesterReport } from '@/lib/report';
import { computeAchievements } from '@/lib/achievements';
import { Card, Empty, SectionHeader } from '@/components/ui';
import ReportPoster from './report-poster';

export const dynamic = 'force-dynamic';

export default async function ReportPage() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <p className="py-24 text-center text-sm text-slate-500">
        <Link href="/login" className="font-bold text-volt hover:underline">
          登录
        </Link>
        后查看你的学期报告
      </p>
    );
  }

  const report = await computeSemesterReport(user.id);
  if (!report) return <Empty>用户不存在</Empty>;

  // F4：成就徽章概览（实时计算，不落库，不影响下方报告布局）
  const achievements = await computeAchievements(user.id);
  const earnedBadges = achievements.all.filter((a) => achievements.earnedCodes.includes(a.code));

  const played = report.matches.played;
  const noData =
    played === 0 && report.bookings.count === 0 && report.meetups === 0 && report.analysis.count === 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Semester Report</p>
          <h1 className="mt-1 text-2xl font-black text-white">
            {report.userName} · {report.semesterLabel}报告
          </h1>
          <p className="mt-2 font-mono text-xs text-slate-500">
            统计周期自 {new Date(report.startDate).toLocaleDateString('zh-CN')} 起
          </p>
        </div>
        <ReportPoster report={report} />
      </div>

      {/* F4：成就徽章一行概览（徽章图标 + 已获得数量） */}
      <div className="flex flex-wrap items-center gap-2 border border-edge bg-panel px-4 py-2.5">
        <span className="text-[10px] font-black uppercase tracking-[0.25em] text-slate-500">
          Badges
        </span>
        <span className="font-mono text-sm font-black text-volt">
          {earnedBadges.length}/{achievements.all.length}
        </span>
        {earnedBadges.map((badge) => (
          <span
            key={badge.code}
            title={`${badge.name} · ${badge.condition}`}
            className="text-lg leading-none"
          >
            {badge.icon}
          </span>
        ))}
        <span className="text-xs text-slate-500">
          {earnedBadges.length > 0 ? '已获得徽章' : '还没有徽章——赢下第一场比赛就能点亮第一枚'}
        </span>
        <Link
          href={`/users/${user.id}`}
          className="ml-auto font-mono text-xs text-flash hover:underline"
        >
          徽章墙 →
        </Link>
      </div>

      {noData ? (
        <Empty>
          本学期还没有数据——预约场地、参加约球、报名比赛、上传分析视频，报告就会长出来！
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { n: report.matches.played, label: '完赛场次', en: 'Matches', hot: false },
              { n: report.matches.wins, label: '胜场', en: 'Wins', hot: true },
              { n: `${report.matches.winRate}%`, label: '胜率', en: 'Win Rate', hot: false },
              { n: report.bookings.hours, label: '球场时长(h)', en: 'Hours', hot: false },
            ].map((s) => (
              <Card key={s.en} className="text-center">
                <div className={`font-mono text-4xl font-black tabular-nums ${s.hot ? 'text-volt' : 'text-white'}`}>
                  {s.n}
                </div>
                <div className="mt-1 text-xs font-bold text-slate-300">{s.label}</div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-slate-600">{s.en}</div>
              </Card>
            ))}
          </div>

          <SectionHeader en="More" zh="更多数据" />
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { n: report.bookings.count, label: '场地预约', en: 'Bookings' },
              { n: report.meetups, label: '约球参与', en: 'Meetups' },
              { n: report.posts, label: '社区发帖', en: 'Posts' },
            ].map((s) => (
              <Card key={s.en} className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-300">{s.label}</span>
                <span className="font-mono text-2xl font-black text-flash">{s.n}</span>
              </Card>
            ))}
          </div>

          {/* F7：月度走势图（纯 CSS 柱状图） */}
          {report.monthly.length > 0 && (
            <Card>
              <h3 className="mb-4 font-black text-white">📈 月度走势</h3>
              <div className="flex items-end justify-around gap-3" style={{ height: 160 }}>
                {report.monthly.map((m) => {
                  const maxPlayed = Math.max(...report.monthly.map((x) => x.played), 1);
                  return (
                    <div key={m.label} className="flex w-16 flex-col items-center justify-end gap-1">
                      <span className="font-mono text-xs font-bold text-white">{m.played}</span>
                      <div className="flex w-full items-end justify-center gap-0.5" style={{ height: 100 }}>
                        <div
                          className="w-4 bg-heat/70"
                          style={{ height: `${(m.played / maxPlayed) * 100}%` }}
                          title={`${m.played} 场`}
                        />
                        <div
                          className="w-4 bg-volt"
                          style={{ height: `${(m.wins / maxPlayed) * 100}%` }}
                          title={`${m.wins} 胜`}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">{m.label}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 flex justify-center gap-4 font-mono text-[10px] text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 bg-heat/70" /> 完赛
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 bg-volt" /> 胜场
                </span>
              </p>
            </Card>
          )}

          {report.analysis.count > 0 && (
            <Card className="border-l-2 border-l-volt">
              <h3 className="mb-2 font-black text-white">🎬 技战术分析</h3>
              <p className="font-mono text-sm text-slate-400">
                本学期共分析 {report.analysis.count} 部视频：{report.analysis.rallies} 个回合 ·{' '}
                <span className="text-volt">{report.analysis.hits} 次击球</span>
              </p>
              <Link href="/analysis" className="mt-2 inline-block font-mono text-xs text-flash hover:underline">
                查看分析任务 →
              </Link>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
