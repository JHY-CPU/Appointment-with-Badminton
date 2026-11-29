'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { FORUM_CATEGORIES } from '@/lib/labels';
import { Button, Card, Field, Input, Select, Textarea } from '@/components/ui';

export default function NewPostPage() {
  const router = useRouter();
  const [form, setForm] = useState({ title: '', category: '约球', content: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api<{ id: string }>('/api/forum/posts', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      router.push(`/forum/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发布失败');
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl py-4">
      <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">New Post</p>
      <h1 className="mb-6 mt-1 text-2xl font-black text-white">发帖</h1>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-4">
          <Field label="板块">
            <Select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              {FORUM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="标题">
            <Input
              value={form.title}
              maxLength={80}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="一句话说清主题"
              required
            />
          </Field>
          <Field label="内容">
            <Textarea
              rows={8}
              value={form.content}
              maxLength={5000}
              onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
              placeholder="约球写清时间/场地/水平要求；求搭子留下联系方式也可以"
              required
            />
          </Field>
          {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '发布中…' : '发布 →'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
