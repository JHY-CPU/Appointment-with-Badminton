import Link from 'next/link';
import type { Metadata } from 'next';
import { getLeaderboard } from '@/lib/leaderboard';
import ShareCard from '@/components/share-card';

export const dynamic = 'force-dynamic';

const SHARE_DESCRIPTION =
  '羽你有约校园羽毛球积分榜总榜分享卡：一键下载图片，把本校球王的战绩分享给同学。';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { absolute: '积分榜 · 分享卡 · 羽你有约' },
    description: SHARE_DESCRIPTION,
    // 卡片里有前三名的真实姓名，与 /leaderboard 一样不进搜索引擎
    robots: { index: false, follow: true },
    openGraph: {
      type: 'website',
      siteName: '羽你有约 · Campus Badminton',
      locale: 'zh_CN',
      title: '积分榜 · 分享卡 · 羽你有约',
      description: SHARE_DESCRIPTION,
    },
  };
}

export default async function ShareLeaderboardPage() {
  // 分享卡只展示前三名，避免图片信息过密
  const top3 = (await getLeaderboard(3)).slice(0, 3);

  const stats =
    top3.length > 0
      ? top3.map((row, i) => ({
          label: `第 ${i + 1} 名 · ${row.wins} 胜`,
          value: row.name,
        }))
      : [{ label: '暂无数据', value: '—' }];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mt-1 text-xl font-semibold text-content">积分榜 · 总榜 · 分享卡</h1>
          <p className="mt-1 text-sm leading-6 text-subtle">
            下载榜单图片发到班级群，或复制链接让同学自己来看完整排名。
          </p>
        </div>
        <Link
          href="/leaderboard"
          className="button-link border border-edge bg-surface-muted px-4 py-2 text-xs font-bold text-content transition-colors hover:border-volt/70 hover:text-volt"
        >
          完整榜单 →
        </Link>
      </div>

      <ShareCard
        title="积分榜 · 总榜"
        subtitle="全部赛事 · 个人累计 · 胜场 → 净胜局 → 净胜分"
        badge="TOP 3"
        stats={stats}
        footer={
          top3.length > 0
            ? `更新于 ${new Date().toLocaleDateString('zh-CN')} · 榜单前 ${top3.length} 名`
            : '还没有完赛数据，去组织一场比赛吧'
        }
        filename="羽你有约-积分榜-总榜"
        shareUrlPath="/share/leaderboard"
      />

      <p className="text-center font-numeric text-xs leading-4 text-muted">
        统计口径与积分榜一致：胜场 → 净胜局 → 净胜分；双打获胜计入双人
      </p>
    </div>
  );
}
