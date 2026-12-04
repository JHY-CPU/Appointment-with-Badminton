import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getProfileData } from '@/lib/profile';
import { computeAchievements } from '@/lib/achievements';
import { computeH2H } from '@/lib/h2h';
import { Badge, Card, Empty, SectionHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function UserProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getProfileData(id);
  if (!profile) notFound();
  const viewer = await getCurrentUser();
  const isSelf = viewer?.id === profile.user.id;
  const isAdmin = viewer?.role === 'ADMIN';
  // S3：学号仅本人和管理员可见
  const showStudentId = isSelf || isAdmin;

  // F4 成就徽章 + F5 交手记录：公开可见，与个人主页现有公开策略一致
  const [achievements, h2h] = await Promise.all([computeAchievements(id), computeH2H(id)]);
  const earnedCodes = new Set(achievements.earnedCodes);

  // 参与中的约球
  const meetupJoins = await db.meetupParticipant.findMany({
    where: { userId: id },
    include: {
      meetup: { include: { venue: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'desc' },
    take: 6,
  });

  // 报名中的赛事
  const registrations = await db.registration.findMany({
    where: { userId: id, status: { not: 'WITHDRAWN' } },
    include: { tournament: { select: { id: true, name: true, status: true } } },
    orderBy: { createdAt: 'desc' },
    take: 6,
  });

  // 我的分析集锦（仅本人可见）
  const analysisTasks = isSelf
    ? await db.analysisTask.findMany({
        where: { userId: id, status: 'DONE' },
        orderBy: { createdAt: 'desc' },
        take: 6,
      })
    : [];

  // 即将到来的预约（仅本人可见）
  const upcomingBookings = isSelf
    ? await db.booking.findMany({
        where: { userId: id },
        include: { venue: { select: { name: true } } },
        orderBy: [{ date: 'desc' }, { startHour: 'desc' }],
        take: 6,
      })
    : [];

  const { user, stats, history } = profile;
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {/* 头部 + 战绩卡 */}
      <Card className="relative overflow-hidden p-7">
        <div className="court-lines absolute inset-0 opacity-40" />
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-black text-white">{user.name}</h1>
              <p className="mt-1 font-mono text-xs text-slate-500">
                {showStudentId && user.studentId ? `学号 ${user.studentId} · ` : ''}加入于{' '}
                {user.createdAt.toLocaleDateString('zh-CN')}
              </p>
            </div>
            {stats.rank && (
              <div className="text-right">
                <div className="font-mono text-4xl font-black text-volt">#{stats.rank}</div>
                <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">
                  Leaderboard
                </div>
              </div>
            )}
          </div>
          <div className="mt-6 grid grid-cols-4 gap-4">
            {[
              { n: stats.wins, label: '胜场', en: 'Wins', hot: true },
              { n: stats.losses, label: '负场', en: 'Losses' },
              { n: stats.played, label: '总场次', en: 'Played' },
              { n: `${stats.winRate}%`, label: '胜率', en: 'Win Rate' },
            ].map((s) => (
              <div key={s.en} className="border-l-2 border-edge pl-3">
                <div className={`font-mono text-2xl font-black tabular-nums ${s.hot ? 'text-volt' : 'text-white'}`}>
                  {s.n}
                </div>
                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                  {s.label} · {s.en}
                </div>
              </div>
            ))}
          </div>
          {stats.played === 0 && (
            <p className="mt-4 text-xs text-slate-500">还没有完赛记录——参加一场比赛，战绩卡就开始记录了！</p>
          )}
        </div>
      </Card>

      {/* F4 成就徽章：全部徽章常驻展示，已获得高亮、未获得灰显并给出条件 */}
      <Card>
        <SectionHeader
          en="Badges"
          zh="成就徽章"
          right={
            <span className="font-mono text-xs text-slate-500">
              {achievements.earnedCodes.length} / {achievements.all.length} 已点亮
            </span>
          }
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {achievements.all.map((badge) => {
            const earned = earnedCodes.has(badge.code);
            return (
              <div
                key={badge.code}
                className={`flex items-start gap-3 border px-3 py-2.5 ${
                  earned ? 'border-volt/40 bg-volt/[0.06]' : 'border-edge bg-black/20'
                }`}
              >
                <span className={`text-2xl leading-none ${earned ? '' : 'opacity-30 grayscale'}`}>
                  {badge.icon}
                </span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-sm font-black ${earned ? 'text-white' : 'text-slate-500'}`}
                    >
                      {badge.name}
                    </span>
                    {earned ? (
                      <Badge color="green">已获得</Badge>
                    ) : (
                      <span className="font-mono text-[10px] uppercase tracking-widest text-slate-600">
                        Locked
                      </span>
                    )}
                  </span>
                  <span
                    className={`mt-0.5 block text-xs leading-5 ${
                      earned ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {earned ? badge.desc : `条件：${badge.condition}`}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      {/* 比赛历史 */}
      <section>
        <h2 className="mb-3 font-black text-white">比赛历史</h2>
        {history.length === 0 ? (
          <Empty>暂无完赛记录</Empty>
        ) : (
          <div className="space-y-1.5">
            {history.map((h) => (
              <Link key={h.id} href={`/tournaments/${h.tournamentId}`} className="block">
                <div
                  className={`flex items-center gap-3 border px-4 py-3 text-sm transition-colors ${
                    h.won === true
                      ? 'border-volt/40 bg-volt/[0.05] hover:border-volt'
                      : h.won === false
                        ? 'border-edge bg-panel hover:border-volt/40'
                        : 'border-edge bg-panel opacity-70'
                  }`}
                >
                  <span
                    className={`w-9 shrink-0 text-center font-mono font-black ${
                      h.won === true ? 'text-volt' : h.won === false ? 'text-heat' : 'text-slate-500'
                    }`}
                  >
                    {h.won === true ? 'WIN' : h.won === false ? 'LOSS' : 'WO'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-white">
                      vs <span className="font-bold">{h.opponent}</span>
                      <span className="ml-2 text-xs text-slate-500">{h.tournamentName}</span>
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-slate-300">{h.score}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* F5 交手记录：公开可见，按总交手场次排序，点击对手进主页 */}
      <section>
        <h2 className="mb-3 font-black text-white">
          交手记录
          <span className="ml-2 font-mono text-xs font-normal tracking-widest text-slate-500">
            H2H · {h2h.length} 位对手
          </span>
        </h2>
        {h2h.length === 0 ? (
          <Empty>打完第一场比赛后这里会出现交手记录</Empty>
        ) : (
          <div className="space-y-1.5">
            {h2h.map((row) => (
              <Link
                key={row.opponentId}
                href={`/users/${row.opponentId}`}
                className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm transition-colors hover:border-volt/50"
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-bold text-white">{row.name}</span>
                  {row.lastTeamName && (
                    <span className="ml-2 text-xs text-slate-500">
                      最近交手队伍：{row.lastTeamName}
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-mono text-sm font-black tabular-nums">
                  <span className="text-volt">{row.wins}</span>
                  <span className="px-1 text-slate-600">-</span>
                  <span className="text-heat">{row.losses}</span>
                  <span className="ml-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    W-L
                  </span>
                </span>
                <span className="w-24 shrink-0 text-right font-mono text-xs text-slate-500">
                  {new Date(row.lastPlayed).toLocaleDateString('zh-CN')}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 赛事报名 */}
      <section>
        <h2 className="mb-3 font-black text-white">赛事报名</h2>
        {registrations.length === 0 ? (
          <Empty>暂无报名</Empty>
        ) : (
          <div className="space-y-1.5">
            {registrations.map((r) => (
              <Link
                key={r.id}
                href={`/tournaments/${r.tournament.id}`}
                className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm transition-colors hover:border-volt/50"
              >
                <span className="font-bold text-white">{r.tournament.name}</span>
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                  {r.tournament.status}
                </span>
                <span className="ml-auto font-mono text-xs text-slate-400">
                  {r.status === 'APPROVED' ? '已通过' : '待审核'}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 约球参与 */}
      <section>
        <h2 className="mb-3 font-black text-white">约球参与</h2>
        {meetupJoins.length === 0 ? (
          <Empty>暂无约球记录</Empty>
        ) : (
          <div className="space-y-1.5">
            {meetupJoins.map((j) => (
              <Link
                key={j.id}
                href={`/meetups/${j.meetupId}`}
                className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm transition-colors hover:border-volt/50"
              >
                <span className="font-mono text-xs text-slate-400">
                  {j.meetup.date.slice(5)} {pad(j.meetup.startHour)}:00
                </span>
                <span className="font-bold text-white">{j.meetup.venue?.name ?? '场地待定'}</span>
                <span className="ml-auto font-mono text-[10px] text-slate-600">{j.meetup.skillLevel}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 本人专属区 */}
      {isSelf && (
        <>
          <Link
            href="/report"
            className="clip-corner flex items-center justify-between gap-4 border border-volt/40 bg-volt/[0.06] px-5 py-4 transition-colors hover:border-volt"
          >
            <span>
              <span className="block font-black text-white">📊 学期报告</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-400">
                完赛场次 / 胜率 / 球场时长 / 击球总数，一键生成可分享的报告海报
              </span>
            </span>
            <span className="shrink-0 font-mono text-xs font-bold text-volt">查看 →</span>
          </Link>

          <Link
            href="/account/password"
            className="flex items-center justify-between gap-4 border border-edge bg-panel px-5 py-3.5 transition-colors hover:border-volt/60"
          >
            <span>
              <span className="block font-black text-white">🔑 修改密码</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-400">
                校验原密码后设置新密码，建议使用 8 位以上的强口令
              </span>
            </span>
            <span className="shrink-0 font-mono text-xs font-bold text-slate-400">Account →</span>
          </Link>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-black text-white">我的预约</h2>
              <Link href="/bookings" className="font-mono text-xs text-flash hover:underline">
                全部预约 →
              </Link>
            </div>
            {upcomingBookings.length === 0 ? (
              <Empty>
                暂无预约 —— 去看看{' '}
                <Link href="/venues" className="font-bold text-volt hover:underline">
                  场地看板
                </Link>
              </Empty>
            ) : (
              <div className="space-y-1.5">
                {upcomingBookings.map((b) => (
                  <div key={b.id} className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm">
                    <span className="font-mono text-xs text-slate-400">{b.date}</span>
                    <span className="font-bold text-white">{b.venue.name}</span>
                    <span className="text-slate-400">{b.courtNo} 号场</span>
                    <span className="font-mono text-volt">
                      {pad(b.startHour)}:00-{pad(b.endHour)}:00
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 font-black text-white">我的分析集锦</h2>
            {analysisTasks.length === 0 ? (
              <Empty>
                还没有分析任务 —— 去{' '}
                <Link href="/analysis/new" className="font-bold text-volt hover:underline">
                  上传打球视频
                </Link>
              </Empty>
            ) : (
              <div className="space-y-1.5">
                {analysisTasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/analysis/${t.id}`}
                    className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm transition-colors hover:border-volt/50"
                  >
                    <span className="font-bold text-white">{t.filename || '未命名视频'}</span>
                    <span className="ml-auto font-mono text-[10px] uppercase tracking-widest text-flash">
                      查看回放 →
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
