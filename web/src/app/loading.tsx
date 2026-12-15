import { BrandMark } from '@/components/icons';
export default function Loading() {
  return <div role="status" aria-live="polite" className="mx-auto flex max-w-xl flex-col items-center gap-5 py-24"><BrandMark className="h-12 w-12 text-volt" /><p className="text-sm text-muted">正在准备球场，请稍候…</p><div aria-hidden="true" className="mt-3 w-full space-y-4"><div className="loading-skeleton h-8 w-2/3" /><div className="loading-skeleton h-24 w-full" /><div className="loading-skeleton h-16 w-full" /></div></div>;
}
