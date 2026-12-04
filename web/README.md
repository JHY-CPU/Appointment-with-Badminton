# web/ — Next.js 业务主端

「羽你有约」的 Web 应用：赛事组织、场地预约、约球、论坛、好友私聊、通知、积分榜、个人主页、分享卡，以及 AI 视频分析的展示与调度。

- 项目总览：[../README.md](../README.md)
- 部署与运维：[../docs/deployment.md](../docs/deployment.md)
- 架构与数据模型：[../docs/architecture.md](../docs/architecture.md)
- API 参考：[../docs/api.md](../docs/api.md)
- 管理员/用户手册：[../docs/admin-guide.md](../docs/admin-guide.md) · [../docs/user-guide.md](../docs/user-guide.md)

> 本目录的 `AGENTS.md` 由 Next.js 自动生成（提示框架版本差异），不是人工维护的文档。

## 技术栈

| 项 | 版本/说明 |
|---|---|
| Next.js | 16.4.6（App Router / Turbopack） |
| React | 19.3 |
| TypeScript | 5.x（strict） |
| Tailwind CSS | 4.x（配置见 `src/app/globals.css`） |
| 数据库 | SQLite + Prisma 6.19.3（`prisma/schema.prisma`，11 个迁移） |
| 认证 | JWT（jose）+ HttpOnly Cookie + `sessionVersion` 全端吊销 |
| 测试 | Vitest（单元/纯函数）、`scripts/smoke*.mjs`（端到端） |

> 版本以 `package.json` / `package-lock.json` 为准。仓库使用 **npm**（`npm ci` 可复现安装）。

## 目录结构

```
src/app/                页面（Server Component 为主）与 API Route Handler
src/app/api/**          53+ 个 API 路由（详见 ../docs/api.md）
src/components/         通用 UI（ui.tsx、移动端导航、通知铃铛等）
src/lib/                业务逻辑与服务层
  scoring/              计分引擎（BWF 预设 + 逐分回放/悔分）
  scheduling/           单循环/淘汰赛/蛇形分组/排名算法
  tournament/           赛程生成、记分操作、队伍、DTO
  booking.ts            场地预约（事务重叠校验 + 唯一约束 + 触发器兜底）
  leaderboard.ts        积分榜统计
  notify.ts             站内通知
  profile.ts            个人主页战绩
  achievements.ts       成就徽章
  h2h.ts                H2H 交手记录
  venue-stats.ts        场馆利用率统计
  export.ts             Excel 导出
  ai.ts                 AI 服务对接（SSRF 防护）
  auth.ts / access.ts   会话与权限
  api.ts / ratelimit.ts / media-serve.ts / ...
prisma/
  schema.prisma         19 个模型
  migrations/           11 个迁移（勿修改已应用的迁移）
  seed.ts               演示数据/生产管理员初始化
scripts/
  smoke.mjs … smoke7.mjs  7 套端到端冒烟（共 145 断言）
  demo-live.mjs         本地演示辅助
public/                 静态资源
```

## 环境变量

复制 `.env.example` 为 `.env` 后填写（**不要提交真实 `.env`**）：

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | ✅ | 默认 `file:./dev.db`（相对 `prisma/` 目录） |
| `SESSION_SECRET` | ✅(生产) | JWT 签名密钥，`openssl rand -hex 32` 生成；生产缺失时鉴权请求会直接报错（fail-fast，不静默回退弱密钥） |
| `AI_SERVICE_URL` | ✅ | AI 服务地址，默认 `http://127.0.0.1:8100` |
| `AI_TOKEN` | ✅(启用 AI 时) | 与 `ai/.env` 完全一致 |
| `WEB_BASE_URL` | ✅ | 站点对外地址，用于 AI 回调、cookie Secure 推断、OG/sitemap |
| `MEDIA_DIR` | ✅ | 媒体目录（默认 `media`，即 `web/media`），与 AI 服务指向同一目录 |
| `COOKIE_SECURE` | 可选 | `true`/`false` 显式指定；HTTPS 部署为 true，纯 HTTP 内网必须 false |
| `RECURRING_MAX_DAYS` | 可选 | 周期预约窗口天数，默认 182（7–366） |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 可选 | 仅首次 `npm run seed`（非 demo）初始化管理员用；密码 ≥8 位 |

完整说明见 [部署指南](../docs/deployment.md#3-环境变量)。

## 本地开发

前置：Node.js（建议 ≥20，本项目在 Node 24 验证）、npm。

```bash
cd web
npm ci                     # 安装依赖（已有 node_modules 时可跳过）
cp .env.example .env       # Windows: copy .env.example .env
# 编辑 .env：至少填 DATABASE_URL、SESSION_SECRET；启用 AI 时填 AI_TOKEN/WEB_BASE_URL

npx prisma migrate deploy  # 应用已有迁移（新库/已有库都适用）
npx prisma generate        # schema 变更后生成 Prisma Client

# 演示数据 + 演示管理员（仅本地！会创建演示赛事/帖子，并把 admin@demo.cn 密码设为 admin123）
npm run seed -- --demo

npm run dev                # http://localhost:3000
```

生产/自定义管理员初始化（不创建演示数据）：

```bash
# PowerShell 示例
$env:ADMIN_EMAIL="ops@你的学校域名"
$env:ADMIN_PASSWORD="至少8位强口令"
npm run seed
```

> 管理员账号由 seed 按 `ADMIN_EMAIL` 初始化；注册一律为普通用户。首次登录后请到 `/account/password` 修改密码。

## 常用脚本

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发服务器（Turbopack） |
| `npm run build` | 生产构建 |
| `npm run start` | 启动生产构建（默认 3000 端口） |
| `npm run lint` | ESLint |
| `npm test` | Vitest 单元测试（12 文件 / 119 例） |
| `npm run test:watch` | Vitest watch |
| `npx tsc --noEmit` | TypeScript 类型检查（CI/提交前必跑） |
| `npm run db:migrate` | `prisma migrate dev`（**仅开发新迁移**；已有/生产库用 `npx prisma migrate deploy`） |
| `npm run seed -- --demo` | 写入演示数据（仅本地） |

## 测试

### 1) 静态检查与单元测试

```bash
cd web
npx tsc --noEmit        # 0 错误
npm run lint            # 0 error
npm test                # 119 例
```

### 2) 端到端 smoke（需真实服务）

7 套 smoke 覆盖赛事/淘汰赛/预约/论坛/AI/约球/社交等全流程，共 145 个断言。**每套都必须在全新的 seed 数据库上运行**（脚本之间会互相影响），smoke3/smoke5 还需 AI 服务在线。

```bash
# 终端 1：启动 web（生产构建或 dev 均可，脚本默认连 3100）
cd web && npm run build && npm run start -- -p 3100
# 终端 2：启动 AI（可选，smoke3/5 需要）
cd ai && py -3.11 -m uvicorn main:app --port 8100
# 终端 3：逐套运行（每套前恢复数据库）
cd web
cp prisma/dev.db prisma/dev.db.bak      # 先确保备份了可重复的 seed 库
for s in smoke smoke2 smoke3 smoke4 smoke5 smoke6 smoke7; do
  cp prisma/dev.db.bak prisma/dev.db && rm -f prisma/dev.db-journal
  BASE=http://127.0.0.1:3100 node scripts/$s.mjs || break
done
```

> 项目历史验证记录：7 套 smoke **145/145** 通过（每套独立 seed 库）。AI 服务需与 `web/.env` 的 `AI_TOKEN` 一致、`MEDIA_DIR` 指向同一媒体目录。

## 常见问题

| 症状 | 处理 |
|---|---|
| 启动报 `column sessionVersion does not exist` / 缺表 | 没有执行迁移：`npx prisma migrate deploy` |
| 登录后立刻变未登录 | HTTP 部署未设置 `COOKIE_SECURE=false`（或 `WEB_BASE_URL` 不是 https） |
| 上传视频 413 | 反向代理需 `client_max_body_size 210m`；直连时检查请求体大小 |
| 视频任务一直 `QUEUED` | AI 服务未启动/`AI_TOKEN` 不一致/被并发上限拒绝（见 AI 服务 healthz） |
| AI 任务 401 | `web/.env` 与 `ai/.env` 的 `AI_TOKEN` 不一致 |
| `npm run seed` 报 tsx/子进程错误 | 可用 `node prisma/seed.ts` 直接运行（Node ≥22 支持 TS 类型剥离） |

## 贡献与安全

- 贡献流程与迁移规约见 [CONTRIBUTING.md](../CONTRIBUTING.md)
- 漏洞报告见 [SECURITY.md](../SECURITY.md)
- 变更记录见 [CHANGELOG.md](../CHANGELOG.md)
