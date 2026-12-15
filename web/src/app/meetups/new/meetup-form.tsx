'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Field, Select, Textarea } from '@/components/ui';
import { isValidMeetupTime } from '@/lib/meetup';

const SKILL_LEVELS = ['不限', '新手', '进阶', '高手'];
const pad = (n: number) => String(n).padStart(2, '0');

const HOUR_OPTIONS = Array.from({ length: 15 }, (_, i) => i + 7); // 7..21
const END_HOUR_OPTIONS = Array.from({ length: 16 }, (_, i) => i + 7); // 7..22

export default function MeetupForm({
  venues,
  dates,
}: {
  venues: { id: string; name: string; courtCount: number }[];
  dates: string[];
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    date: dates[0] ?? '',
    startHour: 19,
    endHour: 21,
    capacity: 4,
    skillLevel: '不限',
    venueId: '',
    courtNo: '',
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!isValidMeetupTime(form.startHour, form.endHour)) {
      setError('结束时间需晚于开始时间');
      return;
    }
    setBusy(true);
    try {
      const data = await api<{ id: string }>('/api/meetups', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          venueId: form.venueId || undefined,
          courtNo: form.courtNo ? Number(form.courtNo) : undefined,
        }),
      });
      router.push(`/meetups/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发布失败');
      setBusy(false);
    }
  }

  const selectedVenue = venues.find((v) => v.id === form.venueId);

  return (
    <Card className="p-6">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="日期">
            <Select value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}>
              {dates.map((d) => (
                <option key={d} value={d}>
                  {d.slice(5)}（{['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${d}T12:00:00`).getDay()]}）
                </option>
              ))}
            </Select>
          </Field>
          <Field label="水平要求">
            <Select value={form.skillLevel} onChange={(e) => setForm((f) => ({ ...f, skillLevel: e.target.value }))}>
              {SKILL_LEVELS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Field label="开始">
            <Select
              value={form.startHour}
              onChange={(e) => {
                const startHour = Number(e.target.value);
                setForm((f) => ({
                  ...f,
                  startHour,
                  endHour: f.endHour > startHour ? f.endHour : startHour + 1,
                }));
              }}
            >
              {HOUR_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {pad(h)}:00
                </option>
              ))}
            </Select>
          </Field>
          <Field label="结束">
            <Select value={form.endHour} onChange={(e) => setForm((f) => ({ ...f, endHour: Number(e.target.value) }))}>
              {END_HOUR_OPTIONS.filter((h) => h > form.startHour).map((h) => (
                <option key={h} value={h}>
                  {pad(h)}:00
                </option>
              ))}
            </Select>
          </Field>
          <Field label="总人数" hint="含你自己">
            <Select value={form.capacity} onChange={(e) => setForm((f) => ({ ...f, capacity: Number(e.target.value) }))}>
              {[2, 3, 4, 5, 6, 7, 8].map((c) => (
                <option key={c} value={c}>
                  {c} 人
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label="场馆" hint="选填；填写后可在详情页一键跳转预约">
            <Select value={form.venueId} onChange={(e) => setForm((f) => ({ ...f, venueId: e.target.value, courtNo: '' }))}>
              <option value="">暂不确定</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}（{v.courtCount} 片）
                </option>
              ))}
            </Select>
          </Field>
          <Field label="场地号" hint="选填">
            <Select value={form.courtNo} onChange={(e) => setForm((f) => ({ ...f, courtNo: e.target.value }))} disabled={!selectedVenue}>
              <option value="">待定</option>
              {selectedVenue &&
                Array.from({ length: selectedVenue.courtCount }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1} 号场
                  </option>
                ))}
            </Select>
          </Field>
        </div>

        <Field label="备注" hint="选填，例如「主打双打，快乐第一」">
          <Textarea rows={2} maxLength={100} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
        </Field>

        {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
        <Button type="submit" className="w-full !py-3" disabled={busy}>
          {busy ? '发布中…' : '发布约球 →'}
        </Button>
      </form>
    </Card>
  );
}
