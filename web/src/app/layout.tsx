import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getCurrentUser } from "@/lib/auth";
import LogoutButton from "@/components/logout-button";
import NotificationBell from "@/components/notification-bell";
import FriendsNavBadge from "@/components/friends-nav-badge";
import MobileNav from "@/components/mobile-nav";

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
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 border-b border-edge bg-ink/85 backdrop-blur-md">
          <nav className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4">
            <Link href="/" className="flex items-center gap-3">
              <span className="clip-corner-sm flex h-9 w-9 items-center justify-center bg-volt text-lg">
                🏸
              </span>
              <span className="leading-none">
                <span className="block text-lg font-black tracking-tight text-white">羽你有约</span>
                <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-[0.3em] text-volt">
                  Campus Badminton
                </span>
              </span>
            </Link>
            <div className="hidden items-center gap-3 text-sm font-semibold text-slate-400 lg:flex lg:gap-4">
              <Link href="/" className="transition-colors hover:text-volt">
                赛事
              </Link>
              <Link href="/meetups" className="transition-colors hover:text-volt">
                约球
              </Link>
              {user && (
                <Link href="/friends" className="relative transition-colors hover:text-volt">
                  好友
                  <FriendsNavBadge />
                </Link>
              )}
              <Link href="/venues" className="transition-colors hover:text-volt">
                场地预约
              </Link>
              <Link href="/forum" className="transition-colors hover:text-volt">
                讨论区
              </Link>
              <Link href="/leaderboard" className="transition-colors hover:text-volt">
                积分榜
              </Link>
              <Link href="/analysis" className="transition-colors hover:text-volt">
                视频分析
              </Link>
            </div>
            <div className="ml-auto hidden items-center gap-3 text-sm lg:flex">
              {user ? (
                <>
                  <Link
                    href="/tournaments/new"
                    className="clip-corner-sm bg-volt px-3.5 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
                  >
                    + 创建赛事
                  </Link>
                  <NotificationBell />
                  <Link
                    href={`/users/${user.id}`}
                    className="flex items-center gap-2 border border-edge bg-panel px-3 py-1.5 transition-colors hover:border-volt/60"
                    title="我的主页"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-volt" />
                    <span className="font-bold text-white">{user.name}</span>
                    {user.role === "ADMIN" && (
                      <span className="text-[10px] font-black uppercase tracking-widest text-volt">
                        Admin
                      </span>
                    )}
                  </Link>
                  <LogoutButton />
                </>
              ) : (
                <>
                  <Link href="/login" className="font-semibold text-slate-300 transition-colors hover:text-volt">
                    登录
                  </Link>
                  <Link
                    href="/register"
                    className="clip-corner-sm bg-volt px-4 py-2 text-xs font-bold text-volt-ink transition-all hover:brightness-110"
                  >
                    注册
                  </Link>
                </>
              )}
            </div>
            <div className="ml-auto lg:hidden">
              <MobileNav
                user={user ? { id: user.id, name: user.name, role: user.role } : null}
              />
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-edge py-5 text-center text-xs text-slate-600">
          羽你有约 · CAMPUS BADMINTON · 计分规则跟随世界羽联（2027 年起施行 3×15 新计分制）
        </footer>
      </body>
    </html>
  );
}
