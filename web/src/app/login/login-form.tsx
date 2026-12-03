'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { Button, Card, Field, Input } from '@/components/ui';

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
    <div className="mx-auto max-w-sm py-14">
      <Card className="p-7">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Player Access</p>
        <h1 className="mb-6 mt-1 text-2xl font-black text-white">登录</h1>
        <form onSubmit={submit} className="space-y-4">
          <Field label="邮箱 / 学号">
            <Input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="email 或学号" required />
          </Field>
          <Field label="密码">
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
          <Button type="submit" className="w-full !py-3" disabled={busy}>
            {busy ? '登录中…' : '上场 →'}
          </Button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">
          还没有账号？
          <Link href="/register" className="font-bold text-volt hover:underline">
            立即注册
          </Link>
        </p>
      </Card>
    </div>
  );
}
