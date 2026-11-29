import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 本应用为每请求动态渲染（登录态 + 实时赛况），关闭新一代缓存模式
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
