'use client';

import './globals.css';

/** 根级全局错误页（替换根布局，必须自带 html/body） */
export default function GlobalError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const retryAction = retry ?? reset;
  const message = error instanceof Error ? error.message : '';

  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="flex min-h-screen items-center justify-center bg-ink p-6 text-slate-200">
        <div className="w-full max-w-md text-center">
          <p className="text-5xl">🏸💥</p>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.3em] text-heat">
            Fatal Error
          </p>
          <h1 className="mt-2 text-2xl font-black text-white">应用遇到了严重错误</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            页面无法正常加载。你可以重试一次；如果问题持续出现，请稍后再回来。
          </p>
          {message && (
            <p className="mx-auto mt-3 max-w-sm break-words font-mono text-[10px] leading-4 text-slate-600">
              {message}
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {retryAction && (
              <button
                onClick={() => retryAction()}
                className="clip-corner bg-volt px-4 py-2 text-sm font-bold text-volt-ink transition-all hover:brightness-110"
              >
                重试
              </button>
            )}
            {/* 全局错误页里用原生 <a>，避免路由上下文失效时无法返回 */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              className="clip-corner border border-edge bg-white/[0.03] px-4 py-2 text-sm font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
            >
              返回首页
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
