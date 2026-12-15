'use client';

import { useEffect } from 'react';
import { api } from '@/lib/client';

/**
 * 任务列表页加载后，把排队中的任务自动调度一次。
 * 上传时 AI 服务没启动的任务会一直停在「排队中」，这里让它在 AI 上线后自愈，不用逐个点进详情页。
 */
export function QueuedDispatcher({ taskIds }: { taskIds: string[] }) {
  useEffect(() => {
    if (!taskIds.length) return;
    void Promise.all(
      taskIds.map((id) => api(`/api/analysis/${id}/dispatch`, { method: 'POST' }).catch(() => null)),
    );
  }, [taskIds]);
  return null;
}
