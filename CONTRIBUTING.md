# 贡献指南（Contributing）

感谢你对「羽你有约」的兴趣！本项目是面向校园的开源羽毛球平台（Next.js + SQLite + 可选 Python AI 分析服务），欢迎 Issue、文档、测试与代码贡献。

参与前请阅读：

- [行为准则](CODE_OF_CONDUCT.md)（参与即表示同意遵守）
- [安全策略](SECURITY.md)（**漏洞请走私密渠道，不要公开 Issue**）
- [部署指南](docs/deployment.md)、[架构说明](docs/architecture.md)、[API 参考](docs/api.md)

## 开发环境

前置：Node.js ≥ 20.9（建议 22/24 LTS）、npm、Python 3.11（仅 AI 服务）、ffmpeg（可选，视频剪辑需要）。

### Web 主端

```bash
git clone "<repo-url>" && cd "<repo>/web"
npm ci
cp .env.example .env        # Windows: copy .env.example .env
# 编辑 .env：至少 DATABASE_URL、SESSION_SECRET；启用 AI 时填 AI_TOKEN/WEB_BASE_URL
npx prisma migrate deploy   # 初始化本地库（应用 11 个迁移）
npx prisma generate
npm run seed -- --demo      # 本地演示数据（仅本地！含公开口令账号）
npm run dev                 # http://localhost:3000
```

### AI 服务（可选）

```bash
cd ai
py -3.11 -m pip install -r requirements.txt      # 建议先建 venv
copy .env.example .env                            # 填 AI_TOKEN（与 web 一致）、MEDIA_DIR=../web/media
py -3.11 -m uvicorn main:app --port 8100
```

> 不要提交 `web/.env`、`ai/.env`、`web/prisma/dev.db`、`web/media/`、`ai/models/`、`ai/vendor/` 等本地/生成物（已在 `.gitignore` 中）。

## 提交前检查

在 `web/` 下至少跑完：

```bash
npx tsc --noEmit    # 0 error
npm run lint        # 0 error（现存 10 个 warning 属既有问题，不要新增）
npm test            # Vitest：12 个文件 / 119 例（新增逻辑请补测试）
```

涉及 AI 服务时：

```bash
cd ai
py -3.11 -m py_compile main.py pipeline.py insights.py clips.py detector.py annotate.py shots.py
py -3.11 tests/make_test_video.py            # 生成合成测试视频
# 用非 8100 端口 + 临时 MEDIA_DIR 起服务手工验证接口更安全
```

## 端到端 smoke 测试

仓库有 7 套 smoke（`web/scripts/smoke*.mjs`，共 **145** 个断言），覆盖赛事/淘汰赛/预约/论坛/AI/约球/社交等全流程：

- **每套 smoke 必须在全新的 seed 数据库上运行**（脚本之间会互相写入数据、互相影响）；
- `smoke3`、`smoke5` 需要 AI 服务在线；web 需在 3100 端口（脚本默认 `BASE=http://127.0.0.1:3100`）；
- 先启动 web（`npm run build && npm run start -- -p 3100`），再逐套运行；每套前恢复备份的 seed 库（`cp prisma/dev.db.bak prisma/dev.db && rm -f prisma/dev.db-journal`）；
- 完整命令见 [web/README.md](web/README.md#测试) 与 [docs/deployment.md](docs/deployment.md)。

## 分支与提交约定

- 从 `main` 切分支，命名 `<type>/<简短描述>`，如 `feat/venue-export`、`fix/booking-overlap`、`docs/deploy-nginx`。
- 提交信息遵循 Conventional Commits：`<type>(<scope>): <简短说明>`，常用 type：
  - `feat` 新功能、`fix` 缺陷修复、`docs` 文档、`chore` 杂项/依赖、`refactor` 重构、`perf` 性能、`test` 测试、`ci` 持续集成、`build` 构建、`style` 格式。
- 一个 PR 聚焦一件事：不要把重构与行为变更混在一起；行为变更需说明理由和影响面。
- 关联 Issue：PR 描述里写 `Closes #<issue>`；不要提交自动生成的噪音文件（构建产物、日志、IDE 配置）。

## 代码风格

- TypeScript `strict`；非必要不用 `any`，外部输入先校验再使用；沿用现有 2 空格缩进、路径别名 `@/`。
- 注释/文案以中文为主，风格与现有代码一致；变量、函数、API 字段用简洁英文。
- Next.js 16 App Router：默认 Server Component；需要浏览器状态时才加 `'use client'`；`params`/`searchParams` 是 `Promise`，需要 `await`；本仓库的 Next.js 16 与训练数据中的旧版本有破坏性差异，改代码前先读 `web/node_modules/next/dist/docs/` 对应章节（另见 `web/AGENTS.md` 提示）。
- 不引入未讨论的新运行时依赖；确需引入时说明用途、体积与维护状态。
- 所有密钥/token/服务器地址通过环境变量注入，禁止硬编码。

## 数据库迁移规约

1. **只在开发环境创建迁移**：修改 `web/prisma/schema.prisma` 后执行
   ```bash
   cd web
   npx prisma migrate dev --name "<snake_case_描述>"
   ```
   会生成 `prisma/migrations/<时间戳>_<name>/migration.sql` 并同步本地库。
2. **禁止修改/删除已应用的迁移文件**（包括时间戳目录与 SQL）；修正历史迁移会破坏别人的数据库。
3. **禁止对已有库/生产库执行 `migrate dev` 或 `prisma db push`**；生产与升级统一用 `npx prisma migrate deploy`（见 [部署指南 §7](docs/deployment.md#7-升级部署)）。
4. 提交时同时包含 `schema.prisma` 与新迁移目录；SQLite 的表重建/触发器较特殊，必须人工审查生成的 SQL（参考 `20261203180000_booking_overlap_trigger`）。
5. 迁移相关改动需同步更新 [docs/architecture.md](docs/architecture.md)（迁移列表）与 [CHANGELOG.md](CHANGELOG.md#migrations) 的 `Migrations` 小节。
6. 改 `seed.ts` 时保持「demo 模式只用于本地」的约定，不要写入真实口令/个人信息；生产管理员只能由 `ADMIN_EMAIL`/`ADMIN_PASSWORD` 初始化。

## 新增 API 与页面约定

- API 放在 `web/src/app/api/**/route.ts`，导出 `GET/POST/PATCH/DELETE` 等；路由参数用 `{ params }: { params: Promise<...> }`。
- 统一响应：成功 `ok(data, status)`、失败 `fail(message, status)`（`src/lib/api.ts`），错误信息用中文、不泄露内部细节。
- 每个写接口按需包含：`getCurrentUser()` 鉴权（401）、资源归属/角色校验（403）、输入校验（400）、`rateLimit(...)` 限流、`rejectLargeBody(req, MAX_JSON_BODY_BYTES)` 体积预检。
- 数据访问一律用 Prisma 参数化 API，不拼接 SQL；不要在 API/组件里读取未校验的路径或 URL。
- 媒体响应统一走 `serveMediaFile` + 归属校验（支持 Range），不要新增静态目录直链。
- 页面：Server Component 取数、`metadata` 设置标题；写操作页面必须有登录守卫与提交反馈；保持移动端可用（导航/表格/表单）。
- 新增接口/页面后同步更新 [docs/api.md](docs/api.md) 与相关手册。

## AI 模块改动

- 入口 `ai/main.py`、管线 `pipeline.py`、洞察 `insights.py`、剪辑 `clips.py`、检测器 `detector.py`、击球类型 `shots.py`、标注 `annotate.py`。
- 分析结果 JSON 是与 web 的契约（如 `shots`、`tactical`、`annotatedVideo`），字段变更必须同步 web 端解析并保持向后兼容（旧任务字段缺失不能崩）。
- 新功能默认**失败降级**：剪辑/标注/洞察失败不应让任务整体失败，任务仍应到 `DONE`。
- 新增配置项写入 `ai/.env.example` 与 `ai/README.md` 表格；单进程/单 worker 假设（并发计数在内存），不要引入多 worker 设计。
- 不提交权重文件与 vendor 代码；默认使用 SimpleDetector，TrackNetV3 保持显式启用 + 自动回退。
- 资源约束：单视频 ≤ 600s、并发 1、帧宽 ≤ 1920 为默认值，改动需评估内存（TrackNet 峰值可达数 GB）。

## PR 检查清单

- [ ] 关联 Issue，PR 描述说明「做了什么、为什么、影响面、如何验证」
- [ ] 变更只覆盖本 PR 目标，未混入无关格式化/重构
- [ ] `npx tsc --noEmit`、`npm run lint`、`npm test` 通过（无新增 warning）
- [ ] 涉及交互/接口的改动附验证方式（smoke、curl、截图或录屏）
- [ ] 新增逻辑有单元测试；smoke 相关改动说明在全新 seed 库上的结果
- [ ] schema 变更含迁移文件且只新增、不改旧迁移；生产路径只用 `migrate deploy`
- [ ] 未提交 `.env`、密钥、数据库、媒体、权重、构建产物、学生个人信息
- [ ] 文档同步：`docs/`、`CHANGELOG.md`、`docs/api.md`（接口变更时）
- [ ] 安全相关变更（鉴权/上传/限流/AI 代理）说明风险与防护点

维护者会审查 diff 并运行检查；合并以「可回滚、可验证、文档同步」为准，不追求一次完美。

## 文档与链接

- 项目总览：[README.md](README.md)
- 部署/运维：[docs/deployment.md](docs/deployment.md)
- 架构：[docs/architecture.md](docs/architecture.md) · API：[docs/api.md](docs/api.md)
- 管理员/用户手册：[docs/admin-guide.md](docs/admin-guide.md) · [docs/user-guide.md](docs/user-guide.md)
- Web 开发细节：[web/README.md](web/README.md) · AI 服务：[ai/README.md](ai/README.md)
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · 安全：[SECURITY.md](SECURITY.md) · 变更记录：[CHANGELOG.md](CHANGELOG.md)
