# 羽你有约 🏸

面向学校师生的开源羽毛球平台：**赛事组织 · 场地预约 · 社区 · 积分榜 · 视频 AI 技战术分析**。

> 完整项目介绍（功能总览、技术栈、目录结构、路线图、License 说明）见 [docs/项目总览.md](docs/项目总览.md)。

## 文档导航

所有文档统一放在 [`docs/`](docs/) 目录，并使用中文文件名：

| 文档 | 说明 |
|---|---|
| [文档索引](docs/文档索引.md) | 按角色推荐阅读路径 + 全部文档清单 |
| [项目总览](docs/项目总览.md) | 项目定位、功能总览、技术栈、快速开始、Roadmap |
| [部署指南](docs/部署指南.md) | 环境变量、迁移、Nginx/HTTPS、AI 服务、备份、故障排查 |
| [架构说明](docs/架构说明.md) | 分层结构、认证授权、19 个数据模型、迁移策略、AI 管线 |
| [接口文档](docs/接口文档.md) | 统一响应/鉴权、73 个 API 方法、公开接口、AI 回调 |
| [管理员手册](docs/管理员手册.md) | 建赛/编排/记分/公告/场馆设置/周期审批/利用率看板 |
| [用户手册](docs/用户手册.md) | 预约/约球/论坛/社交/个人主页/AI 视频分析 |
| [前端开发指南](docs/前端开发指南.md) | web 端本地开发、环境变量、测试与 smoke |
| [前端重构说明](docs/前端重构说明.md) · [设计系统](DESIGN.md) | 全站改版范围、界面规范与验证记录 |
| [AI 服务文档](docs/AI服务文档.md) | AI 引擎、TrackNet、洞察、击球类型/标注视频、资源限制 |
| [AI 球技分析优化建议](docs/AI球技分析优化建议.md) | 动作识别/球技分析的现状短板、分阶段路线、数据标注与评测方案、技术选型 |
| [安全策略](docs/安全策略.md) · [贡献指南](docs/贡献指南.md) · [行为准则](docs/行为准则.md) | 社区与安全 |
| [更新日志](docs/更新日志.md) | 版本变更、迁移清单、已知限制 |
| [审查报告归档](docs/审查报告归档/索引.md) | 三轮代码审查与修复报告（历史快照） |

## 快速开始

```bash
cd web
npm ci
cp .env.example .env        # Windows: copy .env.example .env；至少填写 DATABASE_URL / SESSION_SECRET
npx prisma migrate deploy   # 应用数据库迁移（已有库升级也用它）
npm run seed -- --demo      # 仅本地演示：创建演示数据 + 演示管理员 admin@demo.cn/admin123
npm run dev                 # http://localhost:3000
```

- 生产初始化管理员：设置 `ADMIN_EMAIL` / `ADMIN_PASSWORD`（≥8 位）后执行 `npm run seed`（不要加 `--demo`），详见 [部署指南](docs/部署指南.md)。
- AI 视频分析（可选）：见 [AI 服务文档](docs/AI服务文档.md)；web 与 ai 的 `AI_TOKEN`、`MEDIA_DIR` 必须一致。
- 测试：`npx tsc --noEmit`、`npm run lint`、`npm test`；端到端 smoke 见 [前端开发指南](docs/前端开发指南.md#测试)。

## 技术栈

- **web/**：Next.js 16.4.6 · React 19.3 · TypeScript · Tailwind CSS 4 · Prisma 6 + SQLite
- **ai/**：Python 3.11 · FastAPI · OpenCV · MediaPipe（TrackNetV3 可选，默认 SimpleDetector）

## 贡献与安全

- 参与开发前请阅读 [贡献指南](docs/贡献指南.md)（含迁移规约与 PR 检查清单）与 [行为准则](docs/行为准则.md)。
- 安全漏洞请通过 [安全策略](docs/安全策略.md) 中的私密渠道报告，**不要公开 Issue**。
- 许可证：[MIT](LICENSE)。
