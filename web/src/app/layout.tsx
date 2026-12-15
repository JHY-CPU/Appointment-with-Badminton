import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getCurrentUser } from "@/lib/auth";
import LogoutButton from "@/components/logout-button";
import NotificationBell from "@/components/notification-bell";
import MobileNav from "@/components/mobile-nav";
import AppNav, { PageBreadcrumb } from "@/components/app-nav";
import { BrandMark, Icon } from "@/components/icons";

const SITE_DESCRIPTION =
  "面向学校师生的开源羽毛球赛事平台：报名、编排、场地排期、扫码记分、实时比分墙、视频技战术分析。计分规则与世界羽联（BWF）保持一致。";

const FALLBACK_BASE_URL = "http://127.0.0.1:3100";

/** SEO 基底地址：来自 WEB_BASE_URL（部署域名），非法/缺失时回退本地开发地址 */
function resolveMetadataBase(): URL {
  const raw = process.env.WEB_BASE_URL?.trim() || FALLBACK_BASE_URL;
  try {
    return new URL(raw);
  } catch {
    return new URL(FALLBACK_BASE_URL);
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: { default: "羽你有约 — 校园羽毛球赛事平台", template: "%s · 羽你有约" },
  description: SITE_DESCRIPTION,
  // 暂不配置 openGraph.images：仓库内没有中文字体资产，服务端 ImageResponse 渲染中文会缺字；
  // 分享图改由客户端 Canvas 生成（components/share-card.tsx）后下载/转发。
  openGraph: {
    type: "website",
    siteName: "羽你有约 · Campus Badminton",
    locale: "zh_CN",
    title: "羽你有约 — 校园羽毛球赛事平台",
    description: SITE_DESCRIPTION,
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body>
        <a href="#main-content" className="skip-link">跳到主要内容</a>
        <AppNav user={user ? { id: user.id, name: user.name, role: user.role } : null} />
        <div className="app-workspace">
        <header className="app-topbar">
          <Link href="/" className="mobile-brand"><BrandMark /><strong>羽你有约</strong></Link>
          <PageBreadcrumb />
          <div className="topbar-actions">
              {user ? (
                <>
                  <Link
                    href="/tournaments/new"
                    className="button-link button-primary hidden sm:inline-flex"
                  >
                    <Icon name="plus" size={16} />创建赛事
                  </Link>
                  <NotificationBell />
                  <div className="hidden lg:block"><LogoutButton /></div>
                </>
              ) : (
                <>
                  <Link href="/login" className="topbar-login">
                    登录
                  </Link>
                  <Link
                    href="/register"
                    className="button-link button-primary"
                  >
                    加入球场<Icon name="arrow" size={15} />
                  </Link>
                </>
              )}
            <div className="lg:hidden">
              <MobileNav
                user={user ? { id: user.id, name: user.name, role: user.role } : null}
              />
            </div>
          </div>
        </header>
        <main id="main-content" className="app-main" tabIndex={-1}>{children}</main>
        <footer className="app-footer">
          <span>羽你有约<span className="footer-dot">·</span>把热爱留在球场</span>
          <span>计分规则跟随世界羽联 · 2027 年起 3×15</span>
        </footer>
        </div>
      </body>
    </html>
  );
}
