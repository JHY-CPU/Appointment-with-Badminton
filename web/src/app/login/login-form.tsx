'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { BrandMark, Icon } from '@/components/icons';
import CourtGraphic from '@/components/court-graphic';
import { Button, Field, Input } from '@/components/ui';

export default function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ account, password }),
      });
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-story"><BrandMark className="brand-symbol" /><div><h2>有球打。<br />也有朋友在。</h2><p>从第一拍开始，让热爱成为日常。<br />赛事、约球、复盘，记录你在球场的每一步。</p></div><CourtGraphic className="auth-court" /></div>
      <div className="auth-panel"><h1>欢迎回到球场</h1><p>登录后，继续你的比赛与约球。</p>
        <form onSubmit={submit} aria-busy={busy} className="space-y-4">
          <Field label="邮箱 / 学号">
            <Input autoComplete="username" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="email 或学号" required />
          </Field>
          <Field label="密码">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p role="alert" className="rounded-lg border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '登录中…' : <>登录，回到球场<Icon name="arrow" size={16} /></>}
          </Button>
        </form>
        <p className="auth-switch">
          还没有账号？
          <Link href="/register" className="font-bold text-volt hover:underline">
            立即注册
          </Link>
        </p>
        <p className="mt-3 text-center font-numeric text-xs text-muted">
          忘记密码？请联系校园管理员重置
        </p>
      </div>
    </div>
  );
}
