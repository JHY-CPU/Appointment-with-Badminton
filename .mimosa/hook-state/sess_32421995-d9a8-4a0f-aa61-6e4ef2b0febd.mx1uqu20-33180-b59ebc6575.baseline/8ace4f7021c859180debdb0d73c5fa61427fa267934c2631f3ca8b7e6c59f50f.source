'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Field, Input } from '@/components/ui';

interface VenueSettings {
  id: string;
  name: string;
  location: string;
  courtCount: number;
  openHour: number;
  closeHour: number;
  maxHoursPerBooking: number;
  maxHoursPerUserPerDay: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function VenueSettingsForm({ venue }: { venue: VenueSettings }) {
  const router = useRouter();
  const [form, setForm] = useState(venue);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [saved, setSaved] = useState(false);

  function set<K extends keyof VenueSettings>(key: K, value: VenueSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  }

  async function save() {
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/venues/${venue.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      setSaved(true);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-black text-white">{venue.name}</h2>
        <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
          {pad(form.openHour)}:00-{pad(form.closeHour)}:00 · 单笔 {form.maxHoursPerBooking}h · 每日{' '}
          {form.maxHoursPerUserPerDay}h
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="场馆名称">
          <Input value={form.name} maxLength={30} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="位置">
          <Input value={form.location} maxLength={60} onChange={(e) => set('location', e.target.value)} />
        </Field>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="场地数">
          <Input type="number" min={1} max={16} value={form.courtCount} onChange={(e) => set('courtCount', Number(e.target.value))} />
        </Field>
        <Field label="开放">
          <Input type="number" min={0} max={23} value={form.openHour} onChange={(e) => set('openHour', Number(e.target.value))} />
        </Field>
        <Field label="关门">
          <Input type="number" min={1} max={24} value={form.closeHour} onChange={(e) => set('closeHour', Number(e.target.value))} />
        </Field>
        <Field label="单笔上限" hint="小时">
          <Input type="number" min={1} max={8} value={form.maxHoursPerBooking} onChange={(e) => set('maxHoursPerBooking', Number(e.target.value))} />
        </Field>
      </div>
      <div className="mt-4">
        <Field label="每人每天累计上限" hint="小时；防止高峰期被一人长时间占用">
          <Input
            type="number"
            min={1}
            max={12}
            className="!w-32"
            value={form.maxHoursPerUserPerDay}
            onChange={(e) => set('maxHoursPerUserPerDay', Number(e.target.value))}
          />
        </Field>
      </div>
      {msg && <p className="mt-3 text-sm text-heat">{msg}</p>}
      {saved && !msg && <p className="mt-3 text-sm text-volt">✓ 已保存，看板即时生效</p>}
      <div className="mt-4">
        <Button onClick={save} disabled={busy}>
          {busy ? '保存中…' : '保存设置'}
        </Button>
      </div>
    </Card>
  );
}
