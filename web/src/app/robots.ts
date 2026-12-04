import type { MetadataRoute } from 'next';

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

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // /api 为内部接口；/account 为个人设置；/share 为分享落地页（不入索引）
      disallow: ['/api/', '/account/', '/share/'],
    },
    sitemap: `${baseUrl()}/sitemap.xml`,
  };
}
