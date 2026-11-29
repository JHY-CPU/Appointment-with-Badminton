'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { Button, Card, Field, Input, Select } from '@/components/ui';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '',
    email: '',
    studentId: '',
    gender: 'UNKNOWN',
    password: '',
    confirm: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function set(key: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          studentId: form.studentId || undefined,
          gender: form.gender,
          password: form.password,
        }),
      });
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败');
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm py-14">
      <Card className="p-7">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Join The Game</p>
        <h1 className="mb-6 mt-1 text-2xl font-black text-white">注册</h1>
        <form onSubmit={submit} className="space-y-4">
          <Field label="姓名">
            <Input value={form.name} onChange={set('name')} required maxLength={20} />
          </Field>
          <Field label="邮箱">
            <Input type="email" value={form.email} onChange={set('email')} required />
          </Field>
          <Field label="学号" hint="选填；双打报名时队友可通过学号与你配对">
            <Input value={form.studentId} onChange={set('studentId')} />
          </Field>
          <Field label="性别">
            <Select value={form.gender} onChange={set('gender')}>
              <option value="UNKNOWN">保密</option>
              <option value="MALE">男</option>
              <option value="FEMALE">女</option>
            </Select>
          </Field>
          <Field label="密码" hint="至少 6 位">
            <Input type="password" value={form.password} onChange={set('password')} required minLength={6} />
          </Field>
          <Field label="确认密码">
            <Input type="password" value={form.confirm} onChange={set('confirm')} required />
          </Field>
          {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '注册中…' : '加入 →'}
          </Button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">
          已有账号？
          <Link href="/login" className="font-bold text-volt hover:underline">
            直接登录
          </Link>
        </p>
      </Card>
    </div>
  );
}
