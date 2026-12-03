'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui';

/** 根级错误边界：重置/重试 + 返回首页 */
export default function RootError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const retryAction = retry ?? reset;

  useEffect(() => {
    console.error('[page-error]', error);
  }, [error]);

  const message = error instanceof Error ? error.message : '';

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-5 py-24 text-center">
      <span className="text-5xl">🏸💥</span>
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-heat">Something Broke</p>
        <h1 className="mt-2 text-2xl font-black text-white">页面出了点问题</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          请求没能完成，可能是网络波动或服务暂时不可用。可以重试一次，或先回首页。
        </p>
        {message && (
          <p className="mx-auto mt-2 max-w-sm break-words font-mono text-[10px] leading-4 text-slate-600">
            {message}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {retryAction && <Button onClick={() => retryAction()}>重试</Button>}
        <Link
          href="/"
          className="clip-corner border border-edge bg-white/[0.03] px-4 py-2 text-sm font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
