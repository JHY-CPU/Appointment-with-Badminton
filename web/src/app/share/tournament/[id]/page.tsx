import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { loadTournamentBundle } from '@/lib/tournament/dto';
import { STATUS_LABELS, TYPE_LABELS, FORMAT_LABELS } from '@/lib/labels';
import { getPosterData } from '@/lib/poster';
import ShareCard from '@/components/share-card';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/**
 * 生成分享卡文案所需的派生数据。
 * generateMetadata 与页面各调用一次，用 cache 按请求去重，避免同一请求把整份赛事数据（含逐场回放比分）读两遍。
 */
const loadShareData = cache(async (id: string) => {
  const bundle = await loadTournamentBundle(id);
  if (!bundle) return null;

  const t = bundle.tournament;
  // 公开访问只拿得到已通过的报名名单，人数用接口给的总数（含待审核）
  const finished = bundle.matches.filter((m) => m.status === 'FINISHED' || m.status === 'WALKOVER');
  const poster = getPosterData(bundle, TYPE_LABELS[t.type] ?? '');
  const dateLabel = t.startDate ? new Date(t.startDate).toLocaleDateString('zh-CN') : '待定';

  const subtitle = [TYPE_LABELS[t.type] ?? t.type, FORMAT_LABELS[t.format] ?? t.format]
    .join('/')
    .concat(` · ${t.venue || '待定'} · ${dateLabel}`);

  const stats = [
    { label: '报名人数', value: String(bundle.registrationCount) },
    { label: '比赛场次', value: String(bundle.matches.length) },
    { label: '完赛场次', value: String(finished.length) },
    ...(poster.champion ? [{ label: '冠军', value: poster.champion }] : []),
  ];

  return {
    id,
    name: t.name,
    badge: STATUS_LABELS[t.status] ?? t.status,
    subtitle,
    stats,
    dateLabel,
  };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const data = await loadShareData(id);
  if (!data) return { title: '赛事不存在' };

  const description = `「${data.name}」${data.subtitle}：报名 ${data.stats[0].value} 人、${data.stats[1].value} 场比赛、${data.stats[2].value} 场已完赛。下载分享卡，邀请同学一起围观校园羽球赛。`;
  return {
    title: `${data.name} · 分享卡`,
    description,
    openGraph: {
      type: 'website',
      siteName: '羽你有约 · Campus Badminton',
      locale: 'zh_CN',
      title: `${data.name} · 分享卡`,
      description,
    },
  };
}

export default async function ShareTournamentPage({ params }: Props) {
  const { id } = await params;
  const data = await loadShareData(id);
  if (!data) notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mt-1 text-xl font-semibold text-content">{data.name} · 分享卡</h1>
          <p className="mt-1 text-sm leading-6 text-subtle">
            下载图片发到朋友圈 / 班级群，或复制链接邀请同学围观赛事。
          </p>
        </div>
        <Link
          href={`/tournaments/${id}`}
          className="button-link border border-edge bg-surface-muted px-4 py-2 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
        >
          赛事详情 →
        </Link>
      </div>

      <ShareCard
        title={data.name}
        subtitle={data.subtitle}
        badge={data.badge}
        stats={data.stats}
        footer={`${data.dateLabel} · 羽你有约校园羽毛球`}
        filename={`${data.name}-分享卡`}
        shareUrlPath={`/share/tournament/${id}`}
      />

      <p className="text-center font-numeric text-xs leading-4 text-muted">
        图片由浏览器本地绘制，不会上传服务器；如无法下载，请尝试用 Chrome / Edge 打开本页
      </p>
    </div>
  );
}
