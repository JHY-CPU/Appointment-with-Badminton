import type { MetadataRoute } from 'next';
import { db } from '@/lib/db';

// 需要读取数据库（赛事列表）并跟随部署环境（WEB_BASE_URL），不能静态预渲染
export const dynamic = 'force-dynamic';

const FALLBACK_BASE_URL = 'http://127.0.0.1:3100';

/** 站点根地址：来自 WEB_BASE_URL，非法/缺失时回退到本地开发地址 */
function baseUrl(): string {
  const raw = process.env.WEB_BASE_URL?.trim() || FALLBACK_BASE_URL;
  try {
    return new URL(raw).origin;
  } catch {
    return FALLBACK_BASE_URL;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = baseUrl();
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/venues`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${base}/leaderboard`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${base}/forum`, lastModified: now, changeFrequency: 'daily', priority: 0.6 },
  ];

  try {
    // 最多收录 50 个赛事详情页；个人/管理页面不做收录
    const tournaments = await db.tournament.findMany({
      select: { id: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    entries.push(
      ...tournaments.map((t) => ({
        url: `${base}/tournaments/${t.id}`,
        lastModified: t.createdAt,
        changeFrequency: 'weekly' as const,
        priority: 0.7,
      })),
    );
  } catch {
    // 数据库暂不可用时仍输出静态页，避免 /sitemap.xml 直接 500
  }

  return entries;
}
