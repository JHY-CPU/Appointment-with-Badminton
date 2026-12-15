import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

// 全站安全响应头。说明：
// - 不加 CSP：Next.js 会注入内联脚本（bootstrap/ hydration），严格 CSP 需要 nonce 基建，易把全站打挂；
// - HSTS 仅对 HTTPS 生效，HTTP 内网部署时浏览器会忽略，属安全无害的预置；
// - Permissions-Policy 关闭本项目不需要的敏感能力（相机/麦克风/定位）。
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=15552000" },
];

const nextConfig: NextConfig = {
  // 本应用为每请求动态渲染（登录态 + 实时赛况），关闭新一代缓存模式
  cacheComponents: false,
  turbopack: {
    root: projectRoot,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
