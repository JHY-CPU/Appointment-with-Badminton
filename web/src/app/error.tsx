'use client';

import { Icon } from '@/components/icons';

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


  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-5 py-24 text-center">
      <Icon name="racket" size={46} className="text-volt" />
      <div>
        <h1 className="mt-2 text-2xl font-semibold text-content">页面出了点问题</h1>
        <p className="mt-2 text-sm leading-6 text-subtle">
          请求没能完成，可能是网络波动或服务暂时不可用。可以重试一次，或先回首页。
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {retryAction && <Button onClick={() => retryAction()}>重试</Button>}
        <Link
          href="/"
          className="clip-corner border border-edge bg-surface-muted px-4 py-2 text-sm font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
