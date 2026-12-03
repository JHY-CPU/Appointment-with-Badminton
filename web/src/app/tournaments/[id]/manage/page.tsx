import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { loadTournamentBundle } from '@/lib/tournament/dto';
import ManageClient from './manage-client';

export const dynamic = 'force-dynamic';

export default async function ManagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bundle = await loadTournamentBundle(id);
  if (!bundle) notFound();
  const user = await getCurrentUser();
  const allowed = !!user && (user.role === 'ADMIN' || bundle.tournament.organizerId === user.id);
  if (!allowed) {
    return (
      <p className="py-24 text-center font-mono text-sm uppercase tracking-[0.3em] text-slate-500">
        ⛔ 仅限赛事组织者访问
      </p>
    );
  }
  // 组织者后台需要查看报名者学号（公开接口默认脱敏）
  const fullBundle = (await loadTournamentBundle(id, { includeStudentIds: true })) ?? bundle;
  return <ManageClient initial={fullBundle} />;
}
