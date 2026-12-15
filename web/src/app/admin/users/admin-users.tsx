'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card, Input } from '@/components/ui';

interface UserRow {
  id: string;
  name: string;
  email: string;
  studentId: string | null;
  role: string;
  createdAt: string;
}

/** 管理员：查找用户并重置密码。临时口令只在本次操作后展示一次 */
export default function AdminUsers() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<UserRow[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    setBusy(true);
    setError('');
    setTemp(null);
    try {
      setRows(await api<UserRow[]>(`/api/admin/users?q=${encodeURIComponent(query)}`));
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '查找失败');
    } finally {
      setBusy(false);
    }
  }

  async function reset(u: UserRow) {
    if (!confirm(`确定为 ${u.name}（${u.email}）重置密码吗？对方在所有设备上都会被强制退出登录。`)) return;
    setBusy(true);
    setError('');
    setTemp(null);
    try {
      setTemp(await api<{ name: string; password: string }>(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={search} className="flex flex-wrap gap-2">
      <Input
        className="min-w-0 flex-1"
        value={q}
        maxLength={50}
        placeholder="姓名 / 邮箱 / 学号的关键词"
        aria-label="查找用户"
        onChange={(e) => setQ(e.target.value)}
      />
      <Button type="submit" disabled={busy || !q.trim()}>
        {busy ? '处理中…' : '查找'}
      </Button>
      </form>

      {error && <p role="alert" className="mt-3 border border-heat/30 bg-heat/10 px-3 py-2 text-sm text-heat">{error}</p>}

      {temp && (
        <div role="status" className="mt-4 border border-volt/40 bg-volt/10 px-4 py-3">
          <p className="text-sm font-bold text-volt">{temp.name} 的临时口令</p>
          <p className="mt-1 font-numeric text-2xl font-bold tracking-widest text-content">{temp.password}</p>
          <p className="mt-1 text-xs text-muted">只显示这一次。请提醒对方登录后尽快修改密码。</p>
        </div>
      )}

      {searched && rows.length === 0 && !error && (
        <p className="mt-3 text-sm text-muted">没有找到匹配的用户</p>
      )}

      {rows.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-edge text-left text-xs font-bold text-muted">
                <th className="py-2 pr-3">姓名</th>
                <th className="py-2 pr-3">邮箱</th>
                <th className="py-2 pr-3">学号</th>
                <th className="py-2">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className="border-b border-edge/50">
                  <td className="py-2 pr-3 font-bold text-content">
                    {u.name}
                    {u.role === 'ADMIN' && (
                      <span className="ml-2 ui-badge bg-amber-400/15 text-amber-300">管理员</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-subtle">{u.email}</td>
                  <td className="py-2 pr-3 font-numeric text-muted">{u.studentId || '—'}</td>
                  <td className="py-2">
                    <Button size="sm" variant="outline" onClick={() => reset(u)} disabled={busy}>
                      重置密码
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
