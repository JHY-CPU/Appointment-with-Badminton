'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { SCORING_RULES } from '@/lib/scoring/rules';
import { Button, Card, Field, Input, Select, Textarea } from '@/components/ui';

export default function NewTournamentPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    type: 'SINGLES',
    format: 'GROUP_KNOCKOUT',
    rulesId: 'BWF_15',
    description: '',
    venue: '',
    courtCount: 3,
    maxPlayers: 32,
    groupCount: 4,
    advancePerGroup: 2,
    startDate: '',
    registrationDeadline: '',
  });

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api<{ id: string }>('/api/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          type: form.format === 'TEAM' ? 'SINGLES' : form.type,
          startDate: form.startDate || undefined,
          registrationDeadline: form.registrationDeadline || undefined,
        }),
      });
      router.push(`/tournaments/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl py-4">
      <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">New Tournament</p>
      <h1 className="mb-1 mt-1 text-2xl font-black text-white">创建赛事</h1>
      <p className="mb-6 text-sm text-slate-500">创建后即可开放报名，随后一键生成分组与赛程。</p>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-4">
          <Field label="赛事名称">
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} required maxLength={50} placeholder="如：2027 春季学院杯" />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="比赛类型">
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
            <Field label="赛制" hint={form.format === 'TEAM' ? '团体赛按选手报名后由组织者排兵布阵' : undefined}>
              <Select value={form.format} onChange={(e) => set('format', e.target.value)}>
                <option value="GROUP_KNOCKOUT">小组赛 + 淘汰赛（推荐）</option>
                <option value="ROUND_ROBIN">单循环</option>
                <option value="KNOCKOUT">单淘汰</option>
                <option value="TEAM">团体对抗赛（五场三胜）</option>
              </Select>
            </Field>
          </div>

          <Field
            label="计分规则"
            hint={SCORING_RULES[form.rulesId as keyof typeof SCORING_RULES].description}
          >
            <Select value={form.rulesId} onChange={(e) => set('rulesId', e.target.value)}>
              <option value="BWF_15">3×15 新计分制（BWF 2027 年起，默认）</option>
              <option value="BWF_21">3×21 计分制（BWF 2006–2026，2027 年前举办用）</option>
            </Select>
          </Field>

          {form.format === 'GROUP_KNOCKOUT' && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="分组数" hint="报名截止后可按水平蛇形分组">
                <Input
                  type="number"
                  min={2}
                  max={8}
                  value={form.groupCount}
                  onChange={(e) => set('groupCount', Number(e.target.value))}
                />
              </Field>
              <Field label="每组出线数">
                <Input
                  type="number"
                  min={1}
                  max={4}
                  value={form.advancePerGroup}
                  onChange={(e) => set('advancePerGroup', Number(e.target.value))}
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label="场地数量">
              <Input
                type="number"
                min={1}
                max={16}
                value={form.courtCount}
                onChange={(e) => set('courtCount', Number(e.target.value))}
              />
            </Field>
            <Field label="人数上限">
              <Input
                type="number"
                min={4}
                max={256}
                value={form.maxPlayers}
                onChange={(e) => set('maxPlayers', Number(e.target.value))}
              />
            </Field>
          </div>

          <Field label="地点">
            <Input value={form.venue} onChange={(e) => set('venue', e.target.value)} placeholder="如：校体育馆" />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="比赛时间" hint="选填">
              <Input type="datetime-local" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </Field>
            <Field label="报名截止" hint="选填">
              <Input
                type="datetime-local"
                value={form.registrationDeadline}
                onChange={(e) => set('registrationDeadline', e.target.value)}
              />
            </Field>
          </div>

          <Field label="赛事介绍" hint="选填">
            <Textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>

          {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '创建中…' : '创建赛事 →'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
