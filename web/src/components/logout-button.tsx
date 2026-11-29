'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button } from './ui';

export default function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api('/api/auth/logout', { method: 'POST' });
          router.refresh();
          router.push('/');
        } finally {
          setBusy(false);
        }
      }}
    >
      退出
    </Button>
  );
}
