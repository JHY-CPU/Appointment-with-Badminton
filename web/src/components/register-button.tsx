'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button, Input } from './ui';

/** 报名按钮：双打时可选填队友学号自动配对；已报名时可撤销 */
export default function RegisterButton({
  tournamentId,
  isDoubles,
  alreadyRegistered,
  closed,
}: {
  tournamentId: string;
  isDoubles: boolean;
  alreadyRegistered: boolean;
  closed: boolean;
}) {
  const router = useRouter();
  const [partner, setPartner] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function register() {
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/tournaments/${tournamentId}/register`, {
        method: 'POST',
        body: JSON.stringify({ partnerStudentId: partner || undefined }),
      });
      setMsg('报名成功，等待组织者审核');
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '报名失败');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!confirm('确定撤销报名吗？')) return;
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/tournaments/${tournamentId}/register`, { method: 'DELETE' });
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '撤销失败');
    } finally {
      setBusy(false);
    }
  }

  if (closed) return null;

  if (alreadyRegistered) {
    return (
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={withdraw} disabled={busy}>
          撤销报名
        </Button>
        {msg && <span className="text-sm text-gray-500">{msg}</span>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isDoubles && (
        <Input
          className="w-44"
          placeholder="队友学号（选填）"
          value={partner}
          onChange={(e) => setPartner(e.target.value)}
        />
      )}
      <Button onClick={register} disabled={busy}>
        {busy ? '提交中…' : '立即报名'}
      </Button>
      {msg && <span className="text-sm text-gray-500">{msg}</span>}
    </div>
  );
}
