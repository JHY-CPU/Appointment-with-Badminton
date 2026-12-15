'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { Button, Card } from '@/components/ui';

interface PendingRow {
  id: string;
  userName: string;
  venueName: string;
  courtNo: number;
  weekday: number;
  startHour: number;
  endHour: number;
  weeks: number;
  startDate: string;
  note: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 周期预约审批（管理员）：批准后系统自动生成每周预约 */
export default function RecurringApproval() {
  const [rows, setRows] = useState<PendingRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      setRows(await api<PendingRow[]>('/api/bookings/recurring/pending'));
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function review(id: string, approve: boolean) {
    setBusy(true);
    setMsg('');
    try {
      // skipped 是 { date, reason } 数组：以前按数字插值，页面上显示成 [object Object]
      const r = await api<{ status: string; created?: number; skipped?: { date: string; reason: string }[] }>(
        `/api/bookings/recurring/${id}/review`,
        { method: 'POST', body: JSON.stringify({ approve }) },
      );
      if (r.status === 'APPROVED') {
        setMsg(
          `✓ 已批准：成功生成 ${r.created} 周预约${r.skipped?.length ? `，跳过 ${r.skipped.length} 周（${r.skipped.map((s) => `${s.date} ${s.reason}`).join('；')}）` : ''}`,
        );
      } else if (approve) {
        setMsg('没有任何一周能生成预约（已过期或已被占用），该申请已按未通过处理');
      } else {
        setMsg('✓ 已拒绝该申请');
      }
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  if (rows === null) return null;
  if (rows.length === 0) return null; // 无待审批时隐藏整卡

  return (
    <Card>
      <h3 className="mb-3 font-semibold text-content">📅 周期预约审批（{rows.length} 待处理）</h3>
      {msg && <p className="mb-3 text-sm text-volt">{msg}</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-3 border border-edge bg-surface-soft px-4 py-2.5 text-sm">
            <span className="font-bold text-content">{r.userName}</span>
            <span className="text-subtle">{r.venueName} {r.courtNo} 号场</span>
            <span className="font-numeric text-flash">
              每周{WEEKDAYS[r.weekday]} {pad(r.startHour)}:00-{pad(r.endHour)}:00 × {r.weeks} 周
            </span>
            <span className="font-numeric text-xs text-muted">首场 {r.startDate}</span>
            {r.note && <span className="truncate text-xs text-muted">「{r.note}」</span>}
            <span className="ml-auto flex gap-1.5">
              <Button size="sm" onClick={() => review(r.id, true)} disabled={busy}>
                批准
              </Button>
              <Button size="sm" variant="ghost" className="!text-heat hover:!bg-heat/10" onClick={() => review(r.id, false)} disabled={busy}>
                拒绝
              </Button>
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
