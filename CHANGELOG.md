# 更新日志（Changelog）

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格，版本号遵循语义化版本（尚未正式发布，主版本暂用 0.x）。

## [Unreleased]

（后续功能：F8–F19、CI/Docker/备份/监控、AI 精度调优等，见 `README.md` Roadmap 与 `docs/reviews/`。）

## [0.1.0] - 2026-12-04

首个可用版本：在三轮缺陷修复基础上补齐 P0 功能（F2–F7）与 F17 AI 增强，并完善项目文档体系。

### Added

**P0 功能**
- **赛事公告**（F2）：`Announcement` 模型与迁移；组织者后台发布/置顶/删除；发布后自动通知全部报名者；赛事详情页公告卡。
- **报名上限硬校验**（F7）：注册接口在事务内校验报名截止时间与 `maxPlayers`，拒绝过期/超员报名。
- **分享卡 + SEO**（F3）：赛事/积分榜 Canvas 分享图（1080×1350，可下载 PNG/复制链接）；`/share/tournament/[id]`、`/share/leaderboard`；`metadataBase`/OpenGraph、动态 `sitemap.xml`、`robots.txt`。
- **成就徽章**（F4）：首胜/十战/三连胜/五连胜/常约场/分析达人/约球达人；个人主页徽章墙与学期报告概览。
- **H2H 交手记录**（F5）：与每位对手的历史 W-L、最近交手，双打/弃权口径已处理；个人主页展示。
- **场馆利用率看板**（F6）：按日期/时段/场地统计利用率；管理员 API + Excel 三表导出 + `/venues/[id]/stats` 可视化页面。
- **F17 AI 增强**：击球类型识别（高远/杀球/吊球/平抽/网前/未识别）、战术板（左右/前后场、类型位置）、标注视频（H.264，含轨迹与类型标签）；分析页新增对应区块与视频播放/下载。

**文档**
- 新增 `docs/`：部署指南、架构说明、API 参考、管理员手册、用户手册。
- 新增 `SECURITY.md`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`.github/` Issue/PR 模板。
- 重写 `web/README.md`；根 README 增加文档索引并修正过期内容。
- 归档三轮审查/修复报告到 `docs/reviews/`。

### Changed

- AI 默认使用 **SimpleDetector**；TrackNetV3 改为显式开启（`AI_DETECTOR=tracknet` 或 `AI_ENABLE_TRACKNET=true`）。
- AI 资源限制：单视频时长上限 `AI_MAX_VIDEO_SECONDS=600`、并发上限 `AI_MAX_CONCURRENT_JOBS=1`、追踪帧宽上限 `AI_MAX_WIDTH=1920`（轨迹坐标仍还原到原始分辨率）。
- 周期预约不再受散客 14 天窗口限制，改用 `RECURRING_MAX_DAYS`（默认 182 天），审批按申请 `startDate` 锚定。
- 注册/改密口令最短 8 位；注册不再自动产生管理员，管理员由 seed 按 `ADMIN_EMAIL` 初始化（`ADMIN_PASSWORD` 或一次性随机口令）。
- 赛事成绩册导出收紧为「登录 + 组织者/管理员」。
- 弃权（WALKOVER）比分口径：按所用规则常规比分计入净胜局/净胜分（BWF_15 → 15-0×2，BWF_21 → 21-0×2）。
- `.mimosa` 工具状态移出版本库跟踪。

### Fixed

- 积分榜：局分/得分记到 Team.id 导致选手恒 0 与「未知选手」幽灵行。
- 弃权在小组排名/出线中被反向计分（主队弃权胜被判负）。
- 并发逐分记分丢分（改为 scoreLog+status 乐观锁 + 重试）。
- 淘汰赛 BYE 导致场地号错位/丢失；同轮超场地数不再产生错误映射。
- 预约：跨场馆每日上限误判；改小开放时段产生「幽灵预约」；多时段重叠数据库级兜底（SQLite 触发器）；候补 `endHour` 未校验可拖死公开看板。
- 赛事：FINISHED 后仍可改分；移除报名/退赛删除 Team 静默破坏已完赛成绩；团体赛排阵可跨队/性别校验缺失。
- 前端：候补队列入口不可点；通知 `/bookings` 死链；「强制完赛」不可用；未登录可填表单；移动端顶栏溢出；通知删除按钮嵌在链接内；缺 loading/error/404 边界；上传卸载后强制跳转。
- AI：`ai/.env` 不加载导致全部 401；ffmpeg 剪辑失败导致整次分析作废；taskId/videoPath 信任调用方；进度回调阻塞；媒体 Range 整文件读入内存。
- 文档：根 README 重复段落、smoke 列表缺失/计数过期；`web/README.md` 仍为脚手架模板。

### Security

- 会话 Cookie `Secure` 可配置（`COOKIE_SECURE` / `WEB_BASE_URL` 推断），兼容 HTTP 内网部署；新增 `sessionVersion` 实现改密/退出所有设备全端吊销。
- 新增安全响应头（nosniff / frame-options / referrer-policy / permissions-policy / HSTS）。
- 登录新增与 IP 无关的账号维度锁定；限流器增加过期清理与容量上限；补齐上传/分析/发帖/约球/导出等写接口限流。
- 请求体大小预检（413）；媒体流式 Range（支持后缀/开放区间/416）。
- 赛事公开接口/页面/导出不再泄露学号（学号仅本人/管理员/组织者可见）。
- AI 服务：token 常量时间比较、`/docs` 默认关闭、taskId/videoPath 校验、回调去抖与连接复用、`.env` 自动加载 + token 缺失 fail-fast。
- 管理员初始化不再使用固定弱口令（demo 模式除外，且仅限本地）。

### Migrations

本版本新增 3 个迁移（**升级必须先执行 `npx prisma migrate deploy`**）：

- `20261203180000_booking_overlap_trigger`：预约区间重叠的 SQLite 触发器兜底。
- `20261203180100_user_session_version`：`User.sessionVersion`（会话吊销）。
- `20261204090000_announcements`：赛事公告表。

### Notes

- 升级已有数据库请用 `npx prisma migrate deploy`（不要用 `migrate dev` 连接已有/生产库）。
- 演示账号 `admin@demo.cn / admin123` 仅用于本地 `--demo` 初始化；生产必须通过 `ADMIN_EMAIL`/`ADMIN_PASSWORD` 重新初始化或立即改密。
- 当前已知限制：SQLite 单实例、限流为进程内存、媒体无自动清理、无 CI/监控/审计日志、`npm audit` 存在上游无补丁漏洞（详见 `SECURITY.md`）。

## [0.0.1] - 2026-11-29

### Added

- 初始版本：赛事系统（报名/编排/记分/比分墙/海报/抽签/导出/团体赛）、场地预约（看板/候补/周期/场馆设置）、约球、论坛、好友私聊、通知中心、个人主页与学期报告、积分榜、视频 AI 分析一期/二期/三期（回合/集锦/标定/热图/步法/姿态，SimpleDetector + 可选 TrackNetV3）。
- 基础工程：Prisma schema 与迁移、seed 演示数据、62 个单元测试、6 套 smoke 脚本、MIT License。
