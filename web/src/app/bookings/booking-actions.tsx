'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Button } from '@/components/ui';

/** 取消操作按钮：调用 DELETE 接口，成功后 router.refresh()，失败在按钮下方内联提示 */
function CancelAction({
  url,
  label,
  confirmText,
}: {
  url: string;
  label: string;
  confirmText: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function cancel() {
    if (!confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      await api(url, { method: 'DELETE' });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : '取消失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="!text-heat hover:!bg-heat/10"
        onClick={cancel}
        disabled={busy}
      >
        {busy ? '取消中…' : label}
      </Button>
      {error && (
        <span className="max-w-[14rem] text-right font-mono text-[10px] leading-4 text-heat">
          {error}
        </span>
      )}
    </span>
  );
}

/** 取消预约（本人） */
export function CancelBookingButton({ id }: { id: string }) {
  return (
    <CancelAction
      url={`/api/bookings/${id}`}
      label="取消预约"
      confirmText="确定取消这个预约时段吗？取消后该时段会释放给候补队列。"
    />
  );
}

/** 取消候补 */
export function CancelWaitlistButton({ id }: { id: string }) {
  return (
    <CancelAction
      url={`/api/waitlist/${id}`}
      label="取消候补"
      confirmText="确定退出这个时段的候补队列吗？"
    />
  );
}
