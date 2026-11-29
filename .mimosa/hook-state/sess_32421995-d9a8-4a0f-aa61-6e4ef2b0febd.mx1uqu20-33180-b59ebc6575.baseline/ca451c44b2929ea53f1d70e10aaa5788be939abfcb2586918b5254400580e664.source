'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button } from '@/components/ui';

export default function MeetupActions({
  meetupId,
  isHost,
  joinedByMe,
  full,
}: {
  meetupId: string;
  isHost: boolean;
  joinedByMe: boolean;
  full: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMsg('');
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  if (isHost) {
    return (
      <div>
        <Button
          variant="danger"
          onClick={() => {
            if (confirm('确定删除这个约球吗？所有参与者都会收到影响。')) {
              void run(async () => {
                await api(`/api/meetups/${meetupId}`, { method: 'DELETE' });
                router.push('/meetups');
              });
            }
          }}
          disabled={busy}
        >
          删除约球
        </Button>
        {msg && <p className="mt-2 text-sm text-heat">{msg}</p>}
      </div>
    );
  }

  if (joinedByMe) {
    return (
      <div>
        <Button variant="outline" onClick={() => run(() => api(`/api/meetups/${meetupId}/leave`, { method: 'POST' }))} disabled={busy}>
          退出约球
        </Button>
        {msg && <p className="mt-2 text-sm text-heat">{msg}</p>}
      </div>
    );
  }

  return (
    <div>
      <Button onClick={() => run(() => api(`/api/meetups/${meetupId}/join`, { method: 'POST' }))} disabled={busy || full}>
        {full ? '人数已满' : '🤝 一键加入'}
      </Button>
      {msg && <p className="mt-2 text-sm text-heat">{msg}</p>}
    </div>
  );
}
