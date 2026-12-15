'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import type { TournamentBundle } from '@/lib/tournament/dto';
import { REG_STATUS_LABELS, STATUS_LABELS, FORMAT_LABELS, TYPE_LABELS, formatDateTime } from '@/lib/labels';
import { Icon } from '@/components/icons';
import { Badge, Button, Card, Empty, Field, Input, SectionHeader, Select, Textarea } from '@/components/ui';
import TeamSection from './team-section';
import TournamentEditForm from './tournament-edit-form';

export default function ManageClient({ initial }: { initial: TournamentBundle }) {
  const [bundle, setBundle] = useState(initial);
  const [msg, setMsg] = useState('');
  const [notice, setNotice] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [forceFinish, setForceFinish] = useState(false);
  const [seedDraft, setSeedDraft] = useState<Record<string, string>>({});
  const [pairA, setPairA] = useState('');
  const [pairB, setPairB] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const t = bundle.tournament;

  const refresh = async () => {
    const data = await api<TournamentBundle>(`/api/tournaments/${t.id}`);
    setBundle(data);
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMsg('');
    setNotice([]);
    try {
      await fn();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  const statusAction = (action: string, extra?: object) => {
    // 切换动作时复位「强制完赛」确认态，避免误把 force 带到别的操作
    setForceFinish(false);
    return run(async () => {
      const r = await api<{ status: string; notice?: string }>(`/api/tournaments/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, ...extra }),
      });
      setForceFinish(false);
      await refresh();
      // 例如重新开放报名时原截止时间已过：接口会顺延截止时间，并在这里说明
      if (r.notice) setNotice([r.notice]);
    });
  };

  const finish = () =>
    run(async () => {
      try {
        await api(`/api/tournaments/${t.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'finish', ...(forceFinish ? { force: true } : {}) }),
        });
        setForceFinish(false);
        await refresh();
      } catch (e) {
        const message = e instanceof Error ? e.message : '';
        // 仅「还有未完场次」时进入强制完赛确认态；其他失败复位，避免按钮卡在危险态
        setForceFinish(message.includes('还有') && message.includes('未结束'));
        throw e;
      }
    });

  const generate = () =>
    run(async () => {
      const res = await api<{ warnings: string[]; matchCount: number }>(
        `/api/tournaments/${t.id}/generate`,
        { method: 'POST' },
      );
      setNotice([...res.warnings, `✅ 已生成 ${res.matchCount} 场比赛`]);
      await refresh();
    });

  const generateKnockout = () =>
    run(async () => {
      const res = await api<{ warnings: string[]; matchCount: number }>(
        `/api/tournaments/${t.id}/generate-knockout`,
        { method: 'POST' },
      );
      setNotice([...res.warnings, `✅ 已生成 ${res.matchCount} 场淘汰赛`]);
      await refresh();
    });

  const regAction = (action: string, registrationId: string, extra?: object) =>
    run(async () => {
      await api(`/api/tournaments/${t.id}/registrations`, {
        method: 'PATCH',
        body: JSON.stringify({ action, registrationId, ...extra }),
      });
      await refresh();
    });

  const pair = () =>
    run(async () => {
      if (!pairA || !pairB) {
        setMsg('请先在两个下拉框中分别选择一名选手');
        return;
      }
      if (pairA === pairB) {
        setMsg('不能与自己配对');
        return;
      }
      await api(`/api/tournaments/${t.id}/registrations`, {
        method: 'POST',
        body: JSON.stringify({ regAId: pairA, regBId: pairB }),
      });
      setPairA('');
      setPairB('');
      await refresh();
    });

  const publishAnnouncement = () =>
    run(async () => {
      await api(`/api/tournaments/${t.id}/announcements`, {
        method: 'POST',
        body: JSON.stringify({ title: annTitle.trim(), body: annBody.trim(), pinned: annPinned }),
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      await refresh();
      setNotice(['✅ 公告已发布，已给有效报名者发送站内通知']);
    });

  const deleteAnnouncement = (announcementId: string) =>
    run(async () => {
      await api(`/api/tournaments/${t.id}/announcements/${announcementId}`, { method: 'DELETE' });
      await refresh();
    });

  const activeRegs = bundle.registrations.filter((r) => r.status !== 'WITHDRAWN');
  const unpaired = t.type !== 'SINGLES' ? activeRegs.filter((r) => !r.teamId) : [];
  const groupMatches = bundle.matches.filter((m) => m.stage === 'GROUP');
  const koMatches = bundle.matches.filter((m) => m.stage === 'KNOCKOUT');
  const allGroupFinished =
    groupMatches.length > 0 &&
    groupMatches.every((m) => m.status === 'FINISHED' || m.status === 'WALKOVER');
  const canGenerateKo =
    t.format === 'GROUP_KNOCKOUT' &&
    allGroupFinished &&
    koMatches.length === 0 &&
    ['SCHEDULED', 'IN_PROGRESS'].includes(t.status);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="mt-1 text-2xl font-semibold text-content">{t.name} · 组织者后台</h1>
        <p className="mt-1 font-numeric text-xs text-muted">
          {TYPE_LABELS[t.type]} · {FORMAT_LABELS[t.format]} · {STATUS_LABELS[t.status] ?? '状态待更新'}
        </p>
      </div>

      {msg && <p className="border border-heat/30 bg-heat/10 px-4 py-2.5 text-sm text-heat">{msg}</p>}
      {notice.length > 0 && (
        <div className="border border-volt/30 bg-volt/10 px-4 py-2.5 text-sm text-volt">
          {notice.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </div>
      )}

      {/* 状态流转 */}
      <section>
        <SectionHeader en="Match Flow" zh="赛事状态" />
        <Card>
          <div className="flex flex-wrap gap-2">
            {t.status === 'REGISTRATION' && (
              <Button variant="outline" onClick={() => statusAction('close-registration')} disabled={busy}>
                关闭报名，进入编组
              </Button>
            )}
          {t.status === 'GROUPING' && (
            <>
              <Button variant="outline" onClick={() => statusAction('reopen')} disabled={busy}>
                重新开放报名
              </Button>
              {t.format !== 'TEAM' && (
                <Button onClick={generate} disabled={busy}>
                  生成赛程
                </Button>
              )}
            </>
          )}
          {t.status === 'SCHEDULED' && (
            <>
              <Button onClick={() => statusAction('start')} disabled={busy}>
                ⏱ 开赛
              </Button>
              {t.format !== 'TEAM' && (
                <Button variant="outline" onClick={generate} disabled={busy}>
                  重新生成赛程
                </Button>
              )}
            </>
          )}
            {t.status === 'IN_PROGRESS' && (
              <Button variant={forceFinish ? 'danger' : 'warning'} onClick={finish} disabled={busy}>
                {forceFinish ? '强制完赛（未完场次按无结果处理）' : '完赛'}
              </Button>
            )}
            {t.status === 'FINISHED' && <Badge color="gray">赛事已结束</Badge>}
          </div>
          {msg.includes('还有') && msg.includes('未结束') && forceFinish && (
            <p className="mt-3 text-xs font-semibold text-amber-300">
              未完场次将按无结果处理，确认强制完赛请再点击一次上面的按钮
            </p>
          )}
        </Card>
      </section>

      {/* 赛事信息编辑：能改哪些字段随赛事进度变化，key 保证状态或报名情况变化后按最新数据重建表单 */}
      <section>
        <SectionHeader en="Edit" zh="编辑赛事" />
        <TournamentEditForm
          key={`${t.id}-${t.status}-${activeRegs.length > 0}`}
          tournament={t}
          hasRegistrations={activeRegs.length > 0}
          onSaved={refresh}
        />
      </section>

      {/* 生成赛程 */}
      <section>
        <SectionHeader en="Draw" zh="赛程生成" />
        <Card>
          <p className="mb-3 text-sm leading-6 text-subtle">
            当前报名 <span className="font-numeric font-bold text-volt">{activeRegs.length}</span> 人（
            {bundle.teams.length} 支队伍）。生成赛程会按「水平分蛇形分组/种子排位」，
            已生成赛程后重新生成将清空现有比分（仅限未开赛时）。
          </p>
          <div className="flex flex-wrap gap-2">
            {t.format !== 'TEAM' && ['REGISTRATION', 'GROUPING', 'SCHEDULED'].includes(t.status) && (
              <Button variant={t.status === 'SCHEDULED' ? 'outline' : 'primary'} onClick={generate} disabled={busy}>
                {t.status === 'SCHEDULED' ? '重新生成赛程' : '生成赛程'}
              </Button>
            )}
            {canGenerateKo && (
              <Button variant="flash" onClick={generateKnockout} disabled={busy}>
                生成淘汰赛对阵（按小组名次出线）
              </Button>
            )}
            {bundle.matches.length > 0 && (
              <a
                href={`/api/tournaments/${t.id}/export`}
                className="button-link border border-edge bg-surface-muted px-3.5 py-2 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
              >
                <Icon name="download" size={16} />导出成绩册
              </a>
            )}
          </div>
          {t.format === 'GROUP_KNOCKOUT' && !allGroupFinished && groupMatches.length > 0 && (
            <p className="mt-3 font-numeric text-xs text-muted">
              小组赛还有{' '}
              {groupMatches.filter((m) => m.status !== 'FINISHED' && m.status !== 'WALKOVER').length}{' '}
              场未结束，全部结束后可生成淘汰赛对阵
            </p>
          )}
        </Card>
      </section>

      {/* 报名审核 */}
      <section>
        <SectionHeader
          en="Check-in"
          zh="报名审核"
          right={
            <span className="font-numeric text-xs text-muted">
              {activeRegs.filter((r) => r.status === 'PENDING').length} 待审核
            </span>
          }
        />
        <Card>
          {activeRegs.length === 0 ? (
            <Empty>暂无报名</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-edge text-left text-xs font-bold text-muted">
                    <th className="py-2 pr-3">姓名</th>
                    <th className="py-2 pr-3">学号</th>
                    <th className="py-2 pr-3">队伍</th>
                    <th className="py-2 pr-3">水平分</th>
                    <th className="py-2 pr-3">状态</th>
                    <th className="py-2">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRegs.map((r) => (
                    <tr key={r.id} className="border-b border-edge/50">
                      <td className="py-2 pr-3 font-bold text-content">{r.name}</td>
                      <td className="py-2 pr-3 font-numeric text-muted">{r.studentId || '—'}</td>
                      <td className="py-2 pr-3 text-subtle">{r.teamName || '—'}</td>
                      <td className="py-2 pr-3">
                        <Input
                          type="number"
                          className="!w-20 !px-2 !py-1 font-numeric text-sm"
                          value={seedDraft[r.id] ?? String(r.seedScore)}
                          onChange={(e) => setSeedDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                          onBlur={() => {
                            // 留空或输入非数字时不能提交：Number('') 是 0，会把水平分误存成 0
                            const raw = seedDraft[r.id];
                            const v = raw === undefined ? r.seedScore : Number(raw);
                            const valid = raw !== undefined && raw.trim() !== '' && Number.isInteger(v);
                            if (raw !== undefined && !valid) {
                              setMsg('水平分需为 0-3000 的整数');
                              setSeedDraft((d) => {
                                const next = { ...d };
                                delete next[r.id];
                                return next;
                              });
                              return;
                            }
                            if (valid && v !== r.seedScore) {
                              void regAction('setSeed', r.id, { seedScore: v });
                            }
                          }}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <Badge color={r.status === 'APPROVED' ? 'green' : 'amber'}>
                          {REG_STATUS_LABELS[r.status]}
                        </Badge>
                      </td>
                      <td className="py-2">
                        <div className="flex gap-1.5">
                          {r.status === 'PENDING' && (
                            <Button size="sm" onClick={() => regAction('approve', r.id)} disabled={busy}>
                              通过
                            </Button>
                          )}
                          {r.teamId && t.type !== 'SINGLES' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="解除配对，双方回到未配对状态"
                              onClick={() => {
                                if (confirm(`确定解除 ${r.name} 的配对吗？`)) void regAction('unpair', r.id);
                              }}
                              disabled={busy}
                            >
                              拆对
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="!text-heat hover:!bg-heat/10"
                            onClick={() => {
                              if (confirm(`确定移除 ${r.name} 的报名吗？`)) void regAction('remove', r.id);
                            }}
                            disabled={busy}
                          >
                            移除
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 font-numeric text-xs text-muted">
            水平分用于蛇形分组排种子（分高者种子靠前），修改后失焦自动保存
          </p>
        </Card>
      </section>

      {/* 赛事公告：发布后即时给有效报名者推送站内通知 */}
      <section>
        <SectionHeader
          en="Notice"
          zh="赛事公告"
          right={
            <span className="font-numeric text-xs text-muted">{bundle.announcements.length} 条</span>
          }
        />
        <Card>
          <div className="space-y-3">
            <Field label="公告标题" hint="1-60 字；发布后会给有效报名者推送站内通知">
              <Input
                value={annTitle}
                maxLength={60}
                placeholder="如：集合时间调整为 14:00"
                onChange={(e) => setAnnTitle(e.target.value)}
              />
            </Field>
            <Field label="公告正文" hint="1-1000 字">
              <Textarea
                rows={3}
                maxLength={1000}
                placeholder="写清楚变更内容、集合地点与联系人"
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-subtle">
                <input
                  type="checkbox"
                  checked={annPinned}
                  onChange={(e) => setAnnPinned(e.target.checked)}
                  className="h-4 w-4 accent-volt"
                />
                置顶公告（详情页优先展示）
              </label>
              <Button className="ml-auto" onClick={publishAnnouncement} disabled={busy}>
                {busy ? '发布中…' : '发布公告'}
              </Button>
            </div>
          </div>

          <div className="mt-5 space-y-2 border-t border-edge pt-4">
            {bundle.announcements.length === 0 ? (
              <Empty>还没有发布公告</Empty>
            ) : (
              bundle.announcements.map((a) => (
                <div key={a.id} className="border border-edge bg-surface-muted px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.pinned && <Badge color="amber">置顶</Badge>}
                    <span className="font-bold text-content">{a.title}</span>
                    <span className="ml-auto font-numeric text-xs text-muted">
                      {a.authorName} · {formatDateTime(a.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-subtle">{a.body}</p>
                  <div className="mt-2 flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="!text-heat hover:!bg-heat/10"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`确定删除公告「${a.title}」吗？`)) void deleteAnnouncement(a.id);
                      }}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </section>

      {/* 团体赛排兵 */}
      {/* 开赛后仍可紧急调阵（选手受伤等）：已有比分的需强制重排 */}
      {t.format === 'TEAM' && ['GROUPING', 'SCHEDULED', 'IN_PROGRESS'].includes(t.status) && <TeamSection bundle={bundle} />}

      {/* 双打配对 */}
      {t.type !== 'SINGLES' && t.format !== 'TEAM' && (
        <section>
          <SectionHeader en="Team Up" zh="双打配对" />
          <Card>
            {unpaired.length < 2 ? (
              <Empty>没有待配对的选手（已配对 {activeRegs.length - unpaired.length} 人）</Empty>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Select className="!w-48" value={pairA} onChange={(e) => setPairA(e.target.value)}>
                  <option value="">选手 A…</option>
                  {unpaired.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.studentId ? `（${r.studentId}）` : ''}
                    </option>
                  ))}
                </Select>
                <span className="font-semibold text-volt">+</span>
                <Select className="!w-48" value={pairB} onChange={(e) => setPairB(e.target.value)}>
                  <option value="">选手 B…</option>
                  {unpaired
                    .filter((r) => r.id !== pairA)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.studentId ? `（${r.studentId}）` : ''}
                      </option>
                    ))}
                </Select>
                <Button onClick={pair} disabled={busy}>
                  配对组队
                </Button>
              </div>
            )}
            <p className="mt-3 font-numeric text-xs text-muted">
              两人各自报名时互填对方学号可自动配对；未配对选手不会进入赛程
            </p>
          </Card>
        </section>
      )}
    </div>
  );
}
