'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button } from './ui';

export default function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <span className="flex items-center gap-2">
      {error && (
        <span role="alert" className="text-xs text-heat">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await api('/api/auth/logout', { method: 'POST' });
            router.refresh();
            router.push('/');
          } catch {
            // 断网或请求被拦截时也要让用户知道没有退出成功
            setError('退出失败，请重试');
          } finally {
            setBusy(false);
          }
        }}
      >
        退出
      </Button>
    </span>
  );
}
