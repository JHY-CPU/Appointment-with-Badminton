'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Field, Input } from '@/components/ui';

export default function PasswordForm({ userId }: { userId: string }) {
  const router = useRouter();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword.length < 8) {
      setError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirm) {
      setError('两次输入的新密码不一致');
      return;
    }
    if (newPassword === oldPassword) {
      setError('新密码不能与原密码相同');
      return;
    }
    setBusy(true);
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      setDone(true);
      setOldPassword('');
      setNewPassword('');
      setConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setBusy(false);
    }
  }

  /** 退出所有设备：会话版本 +1，包括当前设备在内的全部旧会话立即失效 */
  async function logoutAll() {
    if (logoutAllBusy) return;
    if (!window.confirm('确定要退出所有设备吗？所有设备（包括当前设备）的登录状态都会立即失效，需要重新登录。')) {
      return;
    }
    setError('');
    setNotice('');
    setLogoutAllBusy(true);
    try {
      await api('/api/auth/logout-all', { method: 'POST' });
      setNotice('已退出所有设备，正在跳转到登录页…');
      router.push('/login');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出失败');
      setLogoutAllBusy(false);
    }
  }

  if (done) {
    return (
      <Card className="p-7">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Password Updated</p>
        <h2 className="mb-3 mt-1 text-xl font-black text-white">密码已更新 ✅</h2>
        <p className="mb-5 text-sm leading-6 text-slate-400">
          当前设备已自动续期登录；其它设备上的旧会话已全部失效，需使用新密码重新登录。
        </p>
        <Link
          href={`/users/${userId}`}
          className="clip-corner flex w-full items-center justify-center gap-1.5 bg-volt px-4 py-2 text-sm font-bold tracking-wide text-volt-ink transition-all hover:brightness-110"
        >
          返回个人主页 →
        </Link>
      </Card>
    );
  }

  return (
    <Card className="p-7">
      <form onSubmit={submit} className="space-y-4">
        <Field label="原密码">
          <Input
            type="password"
            autoComplete="current-password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="新密码" hint="至少 8 位，最多 72 位">
          <Input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
            maxLength={72}
          />
        </Field>
        <Field label="确认新密码">
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            maxLength={72}
          />
        </Field>
        {error && <p className="border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}
        <Button type="submit" className="w-full !py-3" disabled={busy || logoutAllBusy}>
          {busy ? '保存中…' : '保存新密码'}
        </Button>
      </form>

      <div className="mt-6 border-t border-edge pt-5">
        <p className="text-sm font-bold text-slate-200">退出所有设备</p>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          所有设备上已登录的会话（包括当前设备）立即失效，每台设备都需要重新登录。
        </p>
        {notice && (
          <p className="mt-3 border border-volt/30 bg-volt/10 px-3 py-2 text-sm text-volt">{notice}</p>
        )}
        <Button
          variant="danger"
          className="mt-3 w-full"
          onClick={logoutAll}
          disabled={logoutAllBusy || busy}
        >
          {logoutAllBusy ? '正在退出…' : '退出所有设备'}
        </Button>
      </div>

      <p className="mt-5 text-center text-sm text-slate-500">
        <Link href={`/users/${userId}`} className="font-bold text-volt hover:underline">
          返回个人主页
        </Link>
      </p>
    </Card>
  );
}
