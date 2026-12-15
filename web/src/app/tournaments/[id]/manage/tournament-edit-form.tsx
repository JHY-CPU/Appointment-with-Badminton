'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import type { TournamentBundle } from '@/lib/tournament/dto';
import { SCORING_RULES } from '@/lib/scoring/rules';
import { Button, Card, Field, Input, Select, Textarea } from '@/components/ui';

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO 时间 → datetime-local 控件值（本地时区） */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 组织者后台：编辑赛事信息。能改哪些字段取决于赛事进行到哪一步（与服务端校验一致） */
export default function TournamentEditForm({
  tournament: t,
  hasRegistrations,
  onSaved,
}: {
  tournament: TournamentBundle['tournament'];
  hasRegistrations: boolean;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState({
    name: t.name,
    description: t.description,
    venue: t.venue,
    startDate: toLocalInput(t.startDate),
    registrationDeadline: toLocalInput(t.registrationDeadline),
    courtCount: String(t.courtCount),
    maxPlayers: String(t.maxPlayers),
    groupCount: String(t.groupCount),
    advancePerGroup: String(t.advancePerGroup),
    rulesId: t.rulesId,
    type: t.type,
    format: t.format,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // 赛程生成后，报名截止、场地数、分组方案、计分规则与已有对阵绑定，不能再改
  const beforeDraw = t.status === 'REGISTRATION' || t.status === 'GROUPING';
  // 类型与赛制决定报名和配对方式，只在没有报名时才能改
  const canChangeFormat = t.status === 'REGISTRATION' && !hasRegistrations;

  function set(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/tournaments/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'edit',
          name: form.name.trim(),
          description: form.description,
          venue: form.venue,
          startDate: form.startDate || null,
          ...(beforeDraw
            ? {
                registrationDeadline: form.registrationDeadline || null,
                courtCount: Number(form.courtCount),
              }
            : {}),
          ...(t.status === 'REGISTRATION' ? { maxPlayers: Number(form.maxPlayers) } : {}),
          ...(beforeDraw && form.format === 'GROUP_KNOCKOUT'
            ? { groupCount: Number(form.groupCount), advancePerGroup: Number(form.advancePerGroup) }
            : {}),
          ...(beforeDraw ? { rulesId: form.rulesId } : {}),
          ...(canChangeFormat
            ? { type: form.format === 'TEAM' ? 'SINGLES' : form.type, format: form.format }
            : {}),
        }),
      });
      setMsg('✓ 已保存');
      await onSaved();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <Field label="赛事名称">
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} required maxLength={50} />
        </Field>
        <Field label="赛事介绍" hint="选填，500 字以内">
          <Textarea
            rows={3}
            value={form.description}
            maxLength={500}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>
        <Field label="地点">
          <Input
            value={form.venue}
            onChange={(e) => set('venue', e.target.value)}
            maxLength={100}
            placeholder="如：校体育馆"
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="比赛时间" hint="选填">
            <Input
              type="datetime-local"
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
            />
          </Field>
          <Field
            label="报名截止"
            hint={beforeDraw ? '选填；留空表示不限时' : '赛程生成后不能再修改'}
          >
            <Input
              type="datetime-local"
              value={form.registrationDeadline}
              onChange={(e) => set('registrationDeadline', e.target.value)}
              disabled={!beforeDraw}
            />
          </Field>
          <Field label="场地数量" hint={beforeDraw ? undefined : '赛程生成后不能再修改'}>
            <Input
              type="number"
              min={1}
              max={16}
              value={form.courtCount}
              onChange={(e) => set('courtCount', e.target.value)}
              disabled={!beforeDraw}
            />
          </Field>
          <Field label="人数上限" hint={t.status === 'REGISTRATION' ? undefined : '报名结束后不能再修改'}>
            <Input
              type="number"
              min={4}
              max={256}
              value={form.maxPlayers}
              onChange={(e) => set('maxPlayers', e.target.value)}
              disabled={t.status !== 'REGISTRATION'}
            />
          </Field>
        </div>

        {beforeDraw && form.format === 'GROUP_KNOCKOUT' && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="分组数">
              <Input
                type="number"
                min={2}
                max={8}
                value={form.groupCount}
                onChange={(e) => set('groupCount', e.target.value)}
              />
            </Field>
            <Field label="每组出线数">
              <Input
                type="number"
                min={1}
                max={4}
                value={form.advancePerGroup}
                onChange={(e) => set('advancePerGroup', e.target.value)}
              />
            </Field>
          </div>
        )}

        {beforeDraw && (
          <Field
            label="计分规则"
            hint={SCORING_RULES[form.rulesId as keyof typeof SCORING_RULES].description}
          >
            <Select value={form.rulesId} onChange={(e) => set('rulesId', e.target.value)}>
              <option value="BWF_15">3×15 新计分制（BWF 2027 年起，默认）</option>
              <option value="BWF_21">3×21 计分制（BWF 2006–2026，2027 年前举办用）</option>
            </Select>
          </Field>
        )}

        {canChangeFormat && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="比赛类型" hint="只有还没人报名时才能修改">
              <Select
                value={form.format === 'TEAM' ? 'SINGLES' : form.type}
                onChange={(e) => set('type', e.target.value)}
                disabled={form.format === 'TEAM'}
              >
                <option value="SINGLES">单打</option>
                <option value="DOUBLES">双打</option>
                <option value="MIXED">混双</option>
              </Select>
            </Field>
            <Field label="赛制">
              <Select value={form.format} onChange={(e) => set('format', e.target.value)}>
                <option value="GROUP_KNOCKOUT">小组赛 + 淘汰赛（推荐）</option>
                <option value="ROUND_ROBIN">单循环</option>
                <option value="KNOCKOUT">单淘汰</option>
                <option value="TEAM">团体对抗赛（五场三胜）</option>
              </Select>
            </Field>
          </div>
        )}

        {msg && (
          <p
            className={
              msg.startsWith('✓')
                ? 'border border-volt/30 bg-volt/10 px-3 py-2 text-sm text-volt'
                : 'border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat'
            }
          >
            {msg}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? '保存中…' : '保存修改'}
        </Button>
      </form>
    </Card>
  );
}
