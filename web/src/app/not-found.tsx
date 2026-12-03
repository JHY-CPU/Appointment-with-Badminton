import Link from 'next/link';

/** 根级 404：中文提示 + 返回首页 / 赛事列表 / 场地看板 */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-5 py-24 text-center">
      <p className="font-mono text-7xl font-black leading-none tracking-tighter text-volt">404</p>
      <div>
        <h1 className="text-2xl font-black text-white">这个页面不存在</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          链接可能已经失效，或内容已被删除。可以返回首页查看赛事列表，也可以去场地看板逛逛。
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="clip-corner bg-volt px-5 py-2.5 text-sm font-bold text-volt-ink transition-all hover:brightness-110"
        >
          ← 返回首页
        </Link>
        <Link
          href="/"
          className="clip-corner border border-edge bg-white/[0.03] px-5 py-2.5 text-sm font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
        >
          赛事列表
        </Link>
        <Link
          href="/venues"
          className="clip-corner border border-edge bg-white/[0.03] px-5 py-2.5 text-sm font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
        >
          场地看板
        </Link>
      </div>
    </div>
  );
}
