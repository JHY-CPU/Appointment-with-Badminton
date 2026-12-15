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
import { Icon } from '@/components/icons';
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
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { id } = await params;
  const rawTab = (await searchParams).tab;
  const requestedTab = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  const tab = requestedTab && TABS.some((item) => item.key === requestedTab) ? requestedTab : 'overview';
  const user = await getCurrentUser();
  // 公开访问只返回已通过的报名 + 当前用户自己的报名（用于显示「我的报名」状态）
  let bundle = await loadTournamentBundle(id, { viewerId: user?.id ?? null });
  if (!bundle) notFound();
  const isOrganizer = !!user && (user.role === 'ADMIN' || bundle.tournament.organizerId === user.id);
  // 学号脱敏：仅组织者/管理员加载学号，公开访问默认隐藏该列
  if (isOrganizer) {
    bundle = (await loadTournamentBundle(id, { includeStudentIds: true })) ?? bundle;
  }
  const t = bundle.tournament;
  const activeRegs = bundle.registrations.filter((r) => r.status !== 'WITHDRAWN');
  // 报名截止时间已过：报名接口会拒绝，页面上也不该再给报名按钮
  const deadlinePassed =
    !!t.registrationDeadline && new Date(t.registrationDeadline).getTime() <= new Date().getTime();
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
    registrations: bundle.registrationCount,
    schedule: bundle.matches.length,
    analysis: await db.analysisTask.count({ where: { tournamentId: id, status: 'DONE' } }),
  };

  function scheduleSection(title: string, en: string, matches: TournamentBundle['matches'], knockout = false) {
    const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
    return (
      <div key={title} className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="button-link bg-volt px-2.5 py-1 text-xs font-semibold text-volt-ink">
            {en}
          </span>
          <h3 className="font-semibold text-content">{title}</h3>
        </div>
        {rounds.map((round) => (
          <div key={round}>
            <div className="mb-1.5 font-numeric text-xs font-bold text-muted">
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

  const renderAnnouncement = (a: TournamentBundle['announcements'][number]) => (
    <div key={a.id} className="rounded-lg bg-surface-soft p-4">
      <div className="flex flex-wrap items-center gap-2">
        {a.pinned && <Badge color="amber">置顶</Badge>}
        <span className="font-bold text-content">{a.title}</span>
        <span className="ml-auto font-numeric text-xs text-muted">
          {a.authorName} · {formatDateTime(a.createdAt)}
        </span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-subtle">{a.body}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* 头部 */}
      <div className="page-heading">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight text-content">{t.name}</h1>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_COLORS[t.status]}`}>
              {t.status === 'IN_PROGRESS' && (
                <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
              )}
              {STATUS_LABELS[t.status]}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-subtle">
            <Badge>{TYPE_LABELS[t.type]}</Badge>
            <Badge>{FORMAT_LABELS[t.format]}</Badge>
            <Badge color={t.rulesId === 'BWF_15' ? 'green' : 'gray'}>{rulesLabel(t.rulesId)}</Badge>
            <span>
              组织者 <span className="font-bold text-content">{t.organizerName}</span>
            </span>
            <span className="font-numeric text-xs">
              <Icon name="pin" size={14} className="mr-1 inline" />{t.venue || '待定'} · {t.courtCount} 片场地
            </span>
            <span className="font-numeric text-xs"><Icon name="clock" size={14} className="mr-1 inline" />{formatDateTime(t.startDate)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOrganizer && (
            <Link
              href={`/tournaments/${id}/manage`}
              className="button-link border border-edge bg-surface-muted px-4 py-2 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
            >
              组织者后台
            </Link>
          )}
          {isOrganizer && (
            <Link
              href={`/tournaments/${id}/score`}
              className="button-link bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-colors hover:brightness-110"
            >
              记分台 →
            </Link>
          )}
          <Link
            href={`/tournaments/${id}/live`}
            className="button-link border border-heat/40 bg-heat/10 px-4 py-2 text-xs font-bold text-heat transition-colors hover:border-heat hover:bg-heat/20"
          >
            <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
            实时比分墙
          </Link>
          <Link
            href={`/share/tournament/${t.id}`}
            className="button-link border border-edge bg-surface-muted px-4 py-2 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
          >
            <Icon name="file" size={15} className="mr-1 inline" />分享卡
          </Link>
          {hasDraw && (
            <Link
              href={`/tournaments/${id}/draw`}
              className="button-link border border-flash/50 bg-flash/10 px-4 py-2 text-xs font-bold text-flash transition-colors hover:bg-flash/20"
            >
              <Icon name="grid" size={15} className="mr-1 inline" />抽签结果
            </Link>
          )}
          {hasChampion && <PosterGenerator data={posterData} />}
        </div>
      </div>

      {/* 赛事公告：置顶优先、最多展示 3 条 */}
      {bundle.announcements.length > 0 && (
        <Card className="border-amber-400/30 bg-amber-400/5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="button-link bg-amber-400 px-2.5 py-1 text-xs font-semibold text-on-brand">
              Notice
            </span>
            <h2 className="text-lg font-semibold text-content">赛事公告</h2>
            {bundle.announcements.length > 3 && (
              <span className="ml-auto font-numeric text-xs text-muted">
                共 {bundle.announcements.length} 条
              </span>
            )}
          </div>
          <div className="space-y-3">{bundle.announcements.slice(0, 3).map(renderAnnouncement)}</div>
          {/* 第 4 条起默认折叠，旧公告不再把页面撑长，也不会看不到 */}
          {bundle.announcements.length > 3 && (
            <details className="mt-3">
              <summary className="cursor-pointer font-numeric text-xs font-bold text-muted hover:text-volt">
                展开其余 {bundle.announcements.length - 3} 条公告
              </summary>
              <div className="mt-3 space-y-3">{bundle.announcements.slice(3).map(renderAnnouncement)}</div>
            </details>
          )}
        </Card>
      )}

      <nav className="task-tabs" aria-label="赛事内容">
        {TABS.map(tb => <Link key={tb.key} href={`/tournaments/${id}?tab=${tb.key}`} aria-current={tab === tb.key ? 'page' : undefined}>{tb.label}{tabCount[tb.key] !== undefined && <span>{tabCount[tb.key]}</span>}</Link>)}
      </nav>

      {/* Tab 内容 */}
      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <h3 className="mb-3 font-semibold text-content">赛事介绍</h3>
            <p className="whitespace-pre-wrap text-sm leading-7 text-subtle">
              {t.description || '组织者还没有填写赛事介绍。'}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
              <div>
                <dt className="text-xs font-bold text-muted">报名截止</dt>
                <dd className="mt-0.5 font-numeric text-content">{formatDateTime(t.registrationDeadline)}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold text-muted">报名人数</dt>
                <dd className="mt-0.5 font-numeric text-content">
                  <span className="text-lg font-semibold text-volt">{bundle.registrationCount}</span>
                  <span className="text-muted"> / {t.maxPlayers}</span>
                </dd>
              </div>
              {t.format === 'GROUP_KNOCKOUT' && (
                <div>
                  <dt className="text-xs font-bold text-muted">分组方案</dt>
                  <dd className="mt-0.5 text-content">
                    约 {t.groupCount} 组，每组前 {t.advancePerGroup} 名出线
                  </dd>
                </div>
              )}
            </dl>
          </Card>
          <div className="space-y-4">
            <Card className="border-volt/25 bg-volt/[0.03]">
              <h3 className="mb-2 font-semibold text-content">计分规则 · {rules.name}</h3>
              <p className="text-sm leading-6 text-subtle">{rules.description}</p>
            </Card>
            <Card>
              <h3 className="mb-2 font-semibold text-content">报名</h3>
              {!user ? (
                <p className="text-sm text-muted">
                  <Link href={`/login?next=${encodeURIComponent(`/tournaments/${id}`)}`} className="font-bold text-volt hover:underline">
                    登录
                  </Link>
                  后即可报名
                </p>
              ) : t.status !== 'REGISTRATION' || (deadlinePassed && !myReg) ? (
                <p className="text-sm text-muted">
                  {t.status !== 'REGISTRATION'
                    ? '报名未开放'
                    : `报名已于 ${formatDateTime(t.registrationDeadline)} 截止`}
                </p>
              ) : (
                <RegisterButton
                  tournamentId={id}
                  isDoubles={t.type !== 'SINGLES'}
                  alreadyRegistered={!!myReg}
                  closed={false}
                />
              )}
              {myReg && (
                <p className="mt-3 font-numeric text-xs text-muted">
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
                  <tr className="border-b border-edge text-left text-xs font-bold text-muted">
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
                      <td className="py-2 pr-3 font-numeric text-muted">{String(i + 1).padStart(2, '0')}</td>
                      <td className="py-2 pr-3 font-bold text-content">{r.name}</td>
                      {isOrganizer && (
                        <td className="py-2 pr-3 font-numeric text-muted">{r.studentId || '—'}</td>
                      )}
                      <td className="py-2 pr-3 text-subtle">{r.teamName || '—'}</td>
                      <td className="py-2 pr-3 font-numeric text-subtle">{r.seedScore}</td>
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
            <p className="mt-3 text-xs text-muted">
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
              <span className="text-2xl font-semibold text-content">{t.teamAName}</span>
              <span className="score-glow font-numeric text-6xl font-semibold tabular-nums text-volt">
                {teamScore.a}
                <span className="mx-2 text-muted">:</span>
                {teamScore.b}
              </span>
              <span className="text-2xl font-semibold text-content">{t.teamBName}</span>
              <span className="font-numeric text-xs text-muted">五场三胜 · 先胜三场者夺冠</span>
            </div>
          )}
          {groupMatches.length > 0 &&
            scheduleSection(t.format === 'GROUP_KNOCKOUT' ? '小组赛' : '循环赛', 'Draw', groupMatches)}
          {koMatches.length > 0 && scheduleSection('淘汰赛', 'Knockout', koMatches, true)}
          {teamMatches.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="button-link bg-volt px-2.5 py-1 text-xs font-semibold text-volt-ink">
                  Team
                </span>
                <h3 className="font-semibold text-content">团体赛五场</h3>
              </div>
              {teamMatches.map((m) => (
                <div key={m.id} className="border border-edge bg-panel px-4 py-3">
                  <div className="mb-1.5 font-numeric text-xs font-bold text-subtle">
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
