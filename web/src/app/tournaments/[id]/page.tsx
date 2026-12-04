import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { loadTournamentBundle, type TournamentBundle } from '@/lib/tournament/dto';
import { getRules } from '@/lib/scoring/rules';
import {
  STATUS_LABELS,
  STATUS_COLORS,
  TYPE_LABELS,
  FORMAT_LABELS,
  REG_STATUS_LABELS,
  rulesLabel,
  formatDateTime,
  knockoutRoundLabel,
} from '@/lib/labels';
import { Badge, Card, Empty } from '@/components/ui';
import { MatchRow } from '@/components/match-row';
import { StandingsTable } from '@/components/standings-table';
import RegisterButton from '@/components/register-button';
import PosterGenerator from './poster-generator';
import AnalysisSection from './analysis-section';
import { getPosterData } from '@/lib/poster';

export const dynamic = 'force-dynamic';

/** 分享卡/搜索引擎元数据：赛事名 + 描述（无描述时用类型/赛制/场馆兜底） */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await db.tournament.findUnique({
    where: { id },
    select: { name: true, description: true, type: true, format: true, venue: true },
  });
  if (!t) return { title: { absolute: '赛事不存在 · 羽你有约' } };
  const title = `${t.name} · 羽你有约`;
  const description =
    t.description.trim() ||
    `${TYPE_LABELS[t.type] ?? t.type}/${FORMAT_LABELS[t.format] ?? t.format} · ${t.venue || '待定'}`;
  // 根 layout 设了 title.template（%s · 羽你有约），此处用 absolute 避免后缀重复
  return { title: { absolute: title }, description, openGraph: { title, description } };
}

const TABS = [
  { key: 'overview', label: '概况', en: 'Info' },
  { key: 'registrations', label: '报名名单', en: 'Players' },
  { key: 'schedule', label: '赛程', en: 'Draw' },
  { key: 'standings', label: '排名', en: 'Standings' },
  { key: 'analysis', label: '技战术分析', en: 'Insights' },
];

export default async function TournamentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const tab = (await searchParams).tab ?? 'overview';
  const user = await getCurrentUser();
  let bundle = await loadTournamentBundle(id);
  if (!bundle) notFound();
  const isOrganizer = !!user && (user.role === 'ADMIN' || bundle.tournament.organizerId === user.id);
  // 学号脱敏：仅组织者/管理员加载学号，公开访问默认隐藏该列
  if (isOrganizer) {
    bundle = (await loadTournamentBundle(id, { includeStudentIds: true })) ?? bundle;
  }
  const t = bundle.tournament;
  const activeRegs = bundle.registrations.filter((r) => r.status !== 'WITHDRAWN');
  const myReg = user ? activeRegs.find((r) => r.userId === user.id) : undefined;
  const rules = getRules(t.rulesId);

  const groupMatches = bundle.matches.filter((m) => m.stage === 'GROUP');
  const koMatches = bundle.matches.filter((m) => m.stage === 'KNOCKOUT');
  const teamMatches = bundle.matches.filter((m) => m.stage === 'TEAM');
  const koMin = koMatches.length ? Math.min(...koMatches.map((m) => m.round)) : 1;
  const koMax = koMatches.length ? Math.max(...koMatches.map((m) => m.round)) : 1;
  const TEAM_ROUND_LABELS = ['男单', '女单', '男双', '女双', '混双'];
  const teamScore =
    t.format === 'TEAM' && teamMatches.length > 0
      ? {
          a: teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.homeTeamId).length,
          b: teamMatches.filter((m) => m.winnerTeamId && m.winnerTeamId === m.awayTeamId).length,
        }
      : null;
  const posterData = getPosterData(bundle, TYPE_LABELS[t.type] ?? '');
  const hasChampion = Boolean(posterData.champion);
  const hasDraw = t.format === 'GROUP_KNOCKOUT' && bundle.groups.length > 0;

  const tabCount: Record<string, number> = {
    registrations: activeRegs.length,
    schedule: bundle.matches.length,
    analysis: await db.analysisTask.count({ where: { tournamentId: id, status: 'DONE' } }),
  };

  function scheduleSection(title: string, en: string, matches: TournamentBundle['matches'], knockout = false) {
    const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
    return (
      <div key={title} className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="clip-corner-sm bg-volt px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-volt-ink">
            {en}
          </span>
          <h3 className="font-black text-white">{title}</h3>
        </div>
        {rounds.map((round) => (
          <div key={round}>
            <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">
              {knockout ? knockoutRoundLabel(round, koMin, koMax) : `第 ${round} 轮 · Round ${round}`}
            </div>
            <div className="space-y-1.5">
              {matches
                .filter((m) => m.round === round)
                .map((m) => (
                  <MatchRow key={m.id} match={m} />
                ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 头部 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-black tracking-tight text-white">{t.name}</h1>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_COLORS[t.status]}`}>
              {t.status === 'IN_PROGRESS' && (
                <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
              )}
              {STATUS_LABELS[t.status]}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-400">
            <Badge>{TYPE_LABELS[t.type]}</Badge>
            <Badge>{FORMAT_LABELS[t.format]}</Badge>
            <Badge color={t.rulesId === 'BWF_15' ? 'green' : 'gray'}>{rulesLabel(t.rulesId)}</Badge>
            <span>
              组织者 <span className="font-bold text-slate-200">{t.organizerName}</span>
            </span>
            <span className="font-mono text-xs">
              📍 {t.venue || '待定'} · {t.courtCount} 片场地
            </span>
            <span className="font-mono text-xs">🕒 {formatDateTime(t.startDate)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOrganizer && (
            <Link
              href={`/tournaments/${id}/manage`}
              className="clip-corner-sm border border-edge bg-white/[0.03] px-4 py-2 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
            >
              组织者后台
            </Link>
          )}
          {isOrganizer && (
            <Link
              href={`/tournaments/${id}/score`}
              className="clip-corner-sm bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
            >
              记分台 →
            </Link>
          )}
          <Link
            href={`/tournaments/${id}/live`}
            className="clip-corner-sm border border-heat/40 bg-heat/10 px-4 py-2 text-xs font-bold text-heat transition-colors hover:border-heat hover:bg-heat/20"
          >
            <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
            实时比分墙
          </Link>
          <Link
            href={`/share/tournament/${t.id}`}
            className="clip-corner-sm border border-edge bg-white/[0.03] px-4 py-2 text-xs font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
          >
            🖼 分享卡
          </Link>
          {hasDraw && (
            <Link
              href={`/tournaments/${id}/draw`}
              className="clip-corner-sm border border-flash/50 bg-flash/10 px-4 py-2 text-xs font-bold text-flash transition-colors hover:bg-flash/20"
            >
              🎬 抽签仪式
            </Link>
          )}
          {hasChampion && <PosterGenerator data={posterData} />}
        </div>
      </div>

      {/* 赛事公告：置顶优先、最多展示 3 条 */}
      {bundle.announcements.length > 0 && (
        <Card className="border-l-2 border-l-amber-400/60">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="clip-corner-sm bg-amber-400 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-black">
              Notice
            </span>
            <h2 className="text-lg font-black text-white">赛事公告</h2>
            {bundle.announcements.length > 3 && (
              <span className="ml-auto font-mono text-xs text-slate-500">
                共 {bundle.announcements.length} 条
              </span>
            )}
          </div>
          <div className="space-y-3">
            {bundle.announcements.slice(0, 3).map((a) => (
              <div key={a.id} className="border-l-2 border-edge pl-3">
                <div className="flex flex-wrap items-center gap-2">
                  {a.pinned && <Badge color="amber">📌 置顶</Badge>}
                  <span className="font-bold text-white">{a.title}</span>
                  <span className="ml-auto font-mono text-xs text-slate-500">
                    {a.authorName} · {formatDateTime(a.createdAt)}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-400">{a.body}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Tab 导航 */}
      <div className="flex gap-6 border-b border-edge">
        {TABS.map((tb) => (
          <Link
            key={tb.key}
            href={`/tournaments/${id}?tab=${tb.key}`}
            className={`-mb-px border-b-2 pb-2.5 text-sm font-bold transition-colors ${
              tab === tb.key ? 'border-volt text-volt' : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            {tb.label}
            {tabCount[tb.key] !== undefined && (
              <span className="ml-1.5 font-mono text-xs text-slate-600">{tabCount[tb.key]}</span>
            )}
          </Link>
        ))}
      </div>

      {/* Tab 内容 */}
      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <h3 className="mb-3 font-black text-white">赛事介绍</h3>
            <p className="whitespace-pre-wrap text-sm leading-7 text-slate-400">
              {t.description || '组织者还没有填写赛事介绍。'}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">报名截止</dt>
                <dd className="mt-0.5 font-mono text-slate-200">{formatDateTime(t.registrationDeadline)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">报名人数</dt>
                <dd className="mt-0.5 font-mono text-slate-200">
                  <span className="text-lg font-black text-volt">{activeRegs.length}</span>
                  <span className="text-slate-500"> / {t.maxPlayers}</span>
                </dd>
              </div>
              {t.format === 'GROUP_KNOCKOUT' && (
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">分组方案</dt>
                  <dd className="mt-0.5 text-slate-200">
                    约 {t.groupCount} 组，每组前 {t.advancePerGroup} 名出线
                  </dd>
                </div>
              )}
            </dl>
          </Card>
          <div className="space-y-4">
            <Card className="border-l-2 border-l-volt">
              <h3 className="mb-2 font-black text-white">计分规则 · {rules.name}</h3>
              <p className="text-sm leading-6 text-slate-400">{rules.description}</p>
            </Card>
            <Card>
              <h3 className="mb-2 font-black text-white">报名</h3>
              {!user ? (
                <p className="text-sm text-slate-500">
                  <Link href="/login" className="font-bold text-volt hover:underline">
                    登录
                  </Link>
                  后即可报名
                </p>
              ) : t.status !== 'REGISTRATION' ? (
                <p className="text-sm text-slate-500">报名未开放</p>
              ) : (
                <RegisterButton
                  tournamentId={id}
                  isDoubles={t.type !== 'SINGLES'}
                  alreadyRegistered={!!myReg}
                  closed={false}
                />
              )}
              {myReg && (
                <p className="mt-3 font-mono text-xs text-slate-500">
                  我的报名：{REG_STATUS_LABELS[myReg.status]}
                  {myReg.teamName && `（${myReg.teamName}）`}
                </p>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === 'registrations' && (
        <Card>
          {activeRegs.length === 0 ? (
            <Empty>还没有人报名</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-edge text-left text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">姓名</th>
                    {isOrganizer && <th className="py-2 pr-3">学号</th>}
                    <th className="py-2 pr-3">队伍</th>
                    <th className="py-2 pr-3">水平分</th>
                    <th className="py-2">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRegs.map((r, i) => (
                    <tr key={r.id} className="border-b border-edge/50">
                      <td className="py-2 pr-3 font-mono text-slate-600">{String(i + 1).padStart(2, '0')}</td>
                      <td className="py-2 pr-3 font-bold text-white">{r.name}</td>
                      {isOrganizer && (
                        <td className="py-2 pr-3 font-mono text-slate-500">{r.studentId || '—'}</td>
                      )}
                      <td className="py-2 pr-3 text-slate-300">{r.teamName || '—'}</td>
                      <td className="py-2 pr-3 font-mono text-slate-400">{r.seedScore}</td>
                      <td className="py-2">
                        <Badge color={r.status === 'APPROVED' ? 'green' : 'amber'}>
                          {REG_STATUS_LABELS[r.status]}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isOrganizer && (
            <p className="mt-3 text-xs text-slate-500">
              审核报名、设置水平分、双打配对请在
              <Link href={`/tournaments/${id}/manage`} className="mx-1 font-bold text-volt hover:underline">
                组织者后台
              </Link>
              操作
            </p>
          )}
        </Card>
      )}

      {tab === 'schedule' && (
        <div className="space-y-6">
          {bundle.matches.length === 0 && <Empty>赛程尚未生成</Empty>}
          {teamMatches.length > 0 && teamScore && (
            <div className="clip-corner flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border border-volt/40 bg-volt/[0.06] px-6 py-5">
              <span className="text-2xl font-black text-white">{t.teamAName}</span>
              <span className="score-glow font-mono text-6xl font-black tabular-nums text-volt">
                {teamScore.a}
                <span className="mx-2 text-slate-600">:</span>
                {teamScore.b}
              </span>
              <span className="text-2xl font-black text-white">{t.teamBName}</span>
              <span className="font-mono text-xs text-slate-500">五场三胜 · 先胜三场者夺冠</span>
            </div>
          )}
          {groupMatches.length > 0 &&
            scheduleSection(t.format === 'GROUP_KNOCKOUT' ? '小组赛' : '循环赛', 'Draw', groupMatches)}
          {koMatches.length > 0 && scheduleSection('淘汰赛', 'Knockout', koMatches, true)}
          {teamMatches.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="clip-corner-sm bg-volt px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.25em] text-volt-ink">
                  Team
                </span>
                <h3 className="font-black text-white">团体赛五场</h3>
              </div>
              {teamMatches.map((m) => (
                <div key={m.id} className="border border-edge bg-panel px-4 py-3">
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-slate-400">
                    第 {m.round} 场 · {TEAM_ROUND_LABELS[m.round - 1] ?? ''}
                  </div>
                  <MatchRow match={m} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'standings' && (
        <Card>
          <StandingsTable standings={bundle.standings} />
        </Card>
      )}

      {tab === 'analysis' && <AnalysisSection tournamentId={id} />}
    </div>
  );
}
