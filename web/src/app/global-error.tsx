'use client';

import { Icon } from '@/components/icons';

import './globals.css';

/** 根级全局错误页（替换根布局，必须自带 html/body） */
export default function GlobalError({
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const retryAction = retry ?? reset;

  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="flex min-h-screen items-center justify-center bg-ink p-6 text-content">
        <div className="w-full max-w-md text-center">
          <Icon name="racket" size={46} className="mx-auto mb-6 text-volt" />
          <h1 className="mt-2 text-2xl font-semibold text-content">应用遇到了严重错误</h1>
          <p className="mt-2 text-sm leading-6 text-subtle">
            页面无法正常加载。你可以重试一次；如果问题持续出现，请稍后再回来。
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {retryAction && (
              <button
                onClick={() => retryAction()}
                className="clip-corner bg-volt px-4 py-2 text-sm font-bold text-volt-ink transition-colors hover:brightness-110"
              >
                重试
              </button>
            )}
            {/* 全局错误页里用原生 <a>，避免路由上下文失效时无法返回 */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              className="clip-corner border border-edge bg-surface-muted px-4 py-2 text-sm font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
            >
              返回首页
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
