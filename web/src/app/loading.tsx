export default function Loading() {
  return (
    <div className="flex flex-col items-center justify-center gap-5 py-32">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-volt/20" />
        <span className="absolute inset-1 rounded-full border border-volt/40 bg-panel" />
        <span className="relative text-2xl">🏸</span>
      </div>
      <p className="font-mono text-[10px] font-bold uppercase tracking-[0.35em] text-slate-500">
        Loading · 加载中…
      </p>
      <div className="h-1 w-44 overflow-hidden bg-white/10">
        <div className="h-full w-1/2 animate-pulse bg-volt" />
      </div>
      <div className="mt-2 w-full max-w-md space-y-2">
        <div className="h-3 w-1/2 animate-pulse rounded-sm bg-white/5" />
        <div className="h-3 w-full animate-pulse rounded-sm bg-white/5" />
        <div className="h-3 w-2/3 animate-pulse rounded-sm bg-white/5" />
      </div>
    </div>
  );
}
