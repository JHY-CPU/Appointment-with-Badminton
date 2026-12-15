'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { BrandMark, Icon } from '@/components/icons';
import CourtGraphic from '@/components/court-graphic';
import { Button, Field, Input, Select } from '@/components/ui';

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
    <div className="auth-layout">
      <div className="auth-story"><BrandMark className="brand-symbol" /><div><h2>有球打。<br />也有朋友在。</h2><p>从第一拍开始，让热爱成为日常。<br />赛事、约球、复盘，记录你在球场的每一步。</p></div><CourtGraphic className="auth-court" /></div>
      <div className="auth-panel"><h1>认识你的下一位球友</h1><p>创建账号，开启你的校园羽球生活。</p>
        <form onSubmit={submit} aria-busy={busy} className="space-y-4">
          <Field label="姓名">
            <Input autoComplete="name" value={form.name} onChange={set('name')} required maxLength={20} />
          </Field>
          <Field label="邮箱">
            <Input autoComplete="email" type="email" value={form.email} onChange={set('email')} required />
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
          <Field label="密码" hint="至少 8 位">
            <Input autoComplete="new-password" type="password" value={form.password} onChange={set('password')} required minLength={8} />
          </Field>
          <Field label="确认密码">
            <Input autoComplete="new-password" type="password" value={form.confirm} onChange={set('confirm')} required />
          </Field>
          {error && <p role="alert" className="rounded-lg border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '注册中…' : <>创建账号<Icon name="arrow" size={16} /></>}
          </Button>
        </form>
        <p className="auth-switch">
          已有账号？
          <Link href="/login" className="font-bold text-volt hover:underline">
            直接登录
          </Link>
        </p>
      </div>
    </div>
  );
}
