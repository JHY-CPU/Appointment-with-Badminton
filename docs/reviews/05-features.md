# 产品功能与工程化建议

> 审查对象：「羽你有约」（仓库根 = 当前工作目录）。只读审查，未修改源码/数据库/media，未启动服务。
> 代码快照：2026-12-03；web = Next.js 16.4.6 + React 19 + Prisma 6 + SQLite，ai = FastAPI + OpenCV + MediaPipe（可选 TrackNetV3）。
> 量化基线：27 个页面、53 个 API route、18 个 Prisma model、8 个 migration、35 个 lib 文件、6 个 AI Python 文件、5 个单测文件（共 62 例，与 README 一致）、7 个 smoke 脚本（README 只列了 6 个）。
> 证据来源：源码通读 + 本地构建/lint 日志 + 2026-12 公开检索（外部资料只作参考，链接见第二节）。

## 一、现状盘点（按模块核对代码）

### 1.1 已实现功能清单

| 模块 | 已实现（关键页面/路由/库） | 边界与缺口 |
|---|---|---|
| 账号与权限 | 邮箱+密码注册登录（bcrypt + jose JWT、httpOnly cookie 7d），首个用户自动 ADMIN；`web/src/lib/auth.ts`、`web/src/app/api/auth/*`、`web/src/app/login`、`web/src/app/register`；个人主页 `web/src/app/users/[id]` | 无找回密码/改密/邮箱验证；无头像、昵称、院系年级、签名；无用户管理后台；无 SSO/CAS/OAuth；`gender` 字段无业务用途 |
| 赛事组织 | 建赛（单打/双打/混双 × 单循环/单淘汰/小组+淘汰 × BWF 规则/场地数/截止时间）`web/src/app/tournaments/new`；报名+审核+撤回（WITHDRAWN）；贝格尔/种子淘汰/蛇形分组 `web/src/lib/scheduling/*`；生成赛程 `web/src/lib/tournament/generate.ts` | `registrationDeadline`、`maxPlayers` 只存不校验；无批量导入；无开赛时间槽；双打学号配对依赖双方自填；无替补/等待名单规则 |
| 计分与比分墙 | 逐分记分/悔分/重置/弃权/换场，`scoreLog` 回放天然支持悔分；BWF_15 与 BWF_21 双预设 `web/src/lib/scoring/*`；记分台 `web/src/app/tournaments/[id]/score`；免登录比分墙+二维码 `.../live` | 无裁判角色与多端并发保护（后写覆盖）；无投屏模式；5s 轮询；无观众互动 |
| 团体对抗赛 | 五场三胜（男单/女单/男双/女双/混双）排阵与生成 `web/src/app/tournaments/[id]/manage/team-section.tsx`；总比分展示 `web/src/app/tournaments/[id]/page.tsx` | 排阵仅组织者操作；无赛前 N 分钟锁定名单；团体榜按队名跨赛事合并 |
| 场地预约 | 场馆×时段看板、预约人姓名透明、14 天可约；事务重叠校验 + 唯一约束双保险；场馆级开放时段/单笔/每日限额；候补队列自动递补；周期预约审批；记录导出 `web/src/lib/booking.ts`、`web/src/app/venues/*`、`web/src/app/api/bookings/*`、`web/src/app/api/waitlist/*` | 无新增/删除场馆 API（`web/src/app/api/venues/route.ts` 仅 GET）；取消=物理删除，无预约状态与历史；无爽约信用、扫码核销、利用率统计 |
| 约球 | 结构化发起/加入/退出/满员；场地占用状态联动；聊天内约球卡片 `web/src/app/meetups/*`、`web/src/app/api/meetups/*` | 无日期/水平筛选与推荐；无周期约球/候补/审批；`skillLevel` 为自由展示字段，无等级体系 |
| 好友与私聊 | 学号/姓名搜索、申请-通过（双向并发自动互通）、文本/图片/约球卡片、已读回执、未读红点、SSE `web/src/app/api/chat/[userId]/stream`、`web/src/lib/social.ts` | 无群聊/拉黑/举报；会话只取 100 条无分页；无好友推荐 |
| 通知中心 | 11 类事件通知、`dedupeKey` 去重、未读计数、读取时扫描提醒（预约 60 分钟内、即将上场）、铃铛 30s 轮询 `web/src/lib/notify.ts` | 无邮件/微信触达、无通知偏好、无赛事公告群发；预约成功通知深链 `/bookings` 404 |
| 个人主页与学期报告 | 排名/胜负/胜率/最近比赛/报名/约球/本人预约与分析集锦 `web/src/lib/profile.ts`；学期报告+月度柱状+Canvas 海报 `web/src/app/report`、`web/src/lib/report.ts` | `/report` 全站无入口（只能手输 URL）；无徽章/连胜/等级；无资料编辑 |
| 积分榜 | 总榜（胜场→净胜局→净胜分）、单打榜、双打组合榜、团体榜 + 领奖台 `web/src/lib/leaderboard.ts`、`web/src/app/leaderboard` | 全历史累计，无赛季/分站/评级；无院系/年级筛选；无 H2H；双打组合榜跨赛事口径未校验 |
| 论坛 | 5 分类、置顶、回帖、作者/管理员删除 `web/src/app/forum/*`、`web/src/app/api/forum/*` | 无搜索/分页/图片/编辑/点赞/举报/审核队列 |
| 视频 AI | 上传（200MB）→ 轨迹追踪 → 回合切分 → 击球统计 → 片段/集锦 → 落点热图/步法/姿态 → 赛事绑定公开展示；`ai/main.py`、`ai/pipeline.py`、`ai/insights.py`、`ai/clips.py`、`web/src/lib/ai.ts`、`web/src/app/analysis/*` | 无真实队列/重试/取消、无并发上限；无击球类型、球员身份、带标注视频、战术建议；媒体 Range 整文件读入内存；无 ffprobe 内容校验与过期清理 |
| 管理端 | 赛事管理/报名审核/水平分/团体排阵、场馆设置、周期预约审批、预约导出 `web/src/app/tournaments/[id]/manage`、`web/src/app/venues/settings` | 无全局管理后台、用户管理、内容审核、操作审计、系统配置 |
| 工程基础 | Prisma 18 model + 8 migration；62 例算法单测（计分/编排/排名）；7 个 smoke 脚本；AI 代理 SSRF 防护 `web/src/lib/ai.ts`；媒体 Range 服务 `web/src/lib/media-serve.ts` | 单测只覆盖算法层；smoke 需真实服务+真实 DB；无 CI/Docker/健康检查/web 监控 |

### 1.2 README/文档与实际不符或已过期

| # | README/文档声称 | 代码事实（证据） | 处理建议 |
|---|---|---|---|
| 1 | 「场馆与场地管理」（README:24） | 无创建/删除场馆接口：`web/src/app/api/venues/route.ts` 仅 GET，`web/src/app/api/venues/[id]/route.ts` 仅 PATCH；新增场馆只能改 seed 或直接写库 | 补 POST/DELETE 或把文案改为「场馆设置」 |
| 2 | 「多场地排期」（README:18） | `web/src/lib/scheduling/schedule.ts` 的 `assignCourts` 只分配「轮次 + 场地号」，`Match` 无 `scheduledAt`，页面不展示具体开赛时间 | 补自动排期时间槽（见 3.F9），或改文案 |
| 3 | 「任务队列 + 实时进度」（README:88） | `ai/main.py:152/205` 每个任务直接 `threading.Thread(daemon=True)`，无队列、并发上限、重试、取消；AI 服务重启后 DB 中任务停留 QUEUED，需手动调 dispatch | 改为「后台线程 + 持久任务表」或真队列；修正 README |
| 4 | 「公开抽签仪式页」（README:20/58） | 仅 `GROUP_KNOCKOUT` 且已分组时可用，其他赛制 `web/src/app/tournaments/[id]/draw/page.tsx` 显示不可用提示 | 补单循环/淘汰抽签动画，或缩小宣传口径 |
| 5 | 「学期报告…可分享」（README:77） | `web/src/app/report/page.tsx` 存在，但全站无 `/report` 链接，只能手输 URL | 导航/个人主页加入口（F1） |
| 6 | 通知中心事件 | `web/src/lib/notify.ts:53` 的 `link: '/bookings'`，仓库不存在该页面，点「场地预约成功」→ 404 | 建「我的预约」页或改指向 `/venues`（F1） |
| 7 | 「报名截止 / 人数上限」（README 未明说但字段存在） | `Tournament.registrationDeadline`、`maxPlayers` 只存/展示，`web/src/app/api/tournaments/[id]/register/route.ts` 未校验 | 补硬校验（F7） |
| 8 | 文档一致性 | `ai/README.md:3` 称「本期仅预留架构位置，未实现算法」，与 6 个实现文件矛盾；根 README L73-80 重复段落且「通知中心」插在 AI 节；README smoke 列表漏 `scripts/smoke7.mjs`；`web/README.md` 仍是 create-next-app 模板 | 统一 README，补 smoke7，重写 web/README |
| 9 | Roadmap「TrackNetV3 权重接入 [x]」 | `ai/detector.py` 适配器已写，但 `ai/vendor/`、`ai/models/` 被 `.gitignore` 忽略且为空，开箱默认 SimpleDetector | README 注明需下载权重（ai/README 已有步骤），或提供下载脚本 |
| 10 | 「npm test 62 例」 | 逐文件计数：engine 28 + knockout 10 + roundRobin 17 + grouping 5 + standings 2 = 62，一致 | 保留，建议 CI 固化 |

### 1.3 工程质量快照（与功能规划相关）

- 正向：`strict: true`；production build 编译成功（路由清单见 `docs/reviews/build.log`）；eslint 0 error / 11 warning（未用变量、`<img>`）；类型检查以 `tsc --noEmit` 为准（审查现场无报错输出）；Prisma migration 齐全；预约并发用「事务 + 唯一约束」双保险；AI 代理有协议/主机允许列表 + `redirect: 'error'`。
- 风险：无 Dockerfile / docker-compose / `.github` CI（Roadmap 已承认）；web 无健康检查路由（只有 AI `/healthz`）；内存限流只覆盖 6 个写接口（全站 38 个写路由）；无 `loading/error/not-found` 边界，无 `generateMetadata/sitemap/robots/manifest`（`public/` 只有 5 个 Next 默认 SVG）；`web/src/app/api/media/[...path]` 的 Range 请求 `readFile` 整个文件；上传用 `req.formData()` 全量缓冲 200MB；AI 线程无上限、无 ffprobe 校验；本地沙箱中 `vitest` 因 worker `spawn EPERM` 未跑通，需在 CI 复核。

## 二、竞品对标与差距

> 外部信息为 2026-12 检索结果，仅作参考，可能随时间变化。

| 参考产品 | 关键差异功能 | 我们现状/差距 | 可借鉴 |
|---|---|---|---|
| [中羽在线](https://baike.baidu.com/item/%E4%B8%AD%E7%BE%BD%E5%9C%A8%E7%BA%BF%E7%BD%91/20101599)（2003 年至今，[App](https://r.app.xiaomi.com/details?id=com.badmintoncn.bbs)） | 资讯/社区/装备库/球星库/全年赛历/赛事订阅/赛事聊天室；App 新增[中羽评级系统与 H2H 记录](https://r.app.xiaomi.com/details?id=com.badmintoncn.bbs) | 无内容资讯、装备库、赛历订阅、评级、H2H；社区仅基础论坛 | 不与其拼内容，把「评级 + 战绩 + H2H」做成校园身份层 |
| [中羽联/羽毛球联盟](https://www.wandoujia.com/apps/6561858)（俱乐部 App） | 俱乐部入驻与后台、会费/财务/消费明细、八人转活动赛制、周边球馆订场、全国竞技场排名、多端报名、二手/商城 | 无持久化 Club/会费/固定活动模板/跨端报名 | 先做轻量「院系队 + 固定活动模板」，别做商城 |
| [Playtomic / RacketPal](https://www.ventureradar.com/keyword/Racket%20Sports#1) | 订场 + 按水平找对手 + 群组/俱乐部运营 SaaS；Playtomic 覆盖 63 国、6000+ 俱乐部 | 无按水平匹配、无拼场/开放场、无俱乐部运营 | 约球应按「等级 + 时间 + 场馆」匹配，而非只按时间排序 |
| [校园场馆管理规则（首师大 2025）](https://tyjxyjb.cnu.edu.cn/docs/2025-05/79edcc000f664b89bcb5349c4a4aee36.docx#1#1#1)、[地大办法](https://tyg.cugb.edu.cn/gzzd/yyxz/) | 扫码入场窗口（开场前 15min～后 30min）、未核销=爽约、7 日 2 次爽约停约 10 天、开始前 30min 可免费取消、黑名单 | 无核销/信用/黑名单/取消时限；取消即删记录 | 预约履约闭环是校园最刚性的差异化能力 |
| [校园赛事系统采购需求](http://www.ccgp-shaanxi.gov.cn/gpx-bid-file/610001/gpx-template/2022/9/2/8a69c4a282a3244b0182fd0028766409.pdf?accessCode=aefd666d87d8fea4b6f80dd95c39cd1d#6#6#6)、[郑州工会智慧办赛案例](https://www.zzgh.org/cxal/60385.jhtml) | Excel 导入报名+逻辑校验、自动抽签编排+时间/场地规划、赛前 10 分钟提交并锁定出场名单、裁判端实时录分、成绩册导出、投屏 | 无批量导入、无时间排期、无领队名单锁定、无裁判角色/多端、无投屏 | 组织者效率三件套：导入、排期、名单锁定 |
| [球类视频分析（PBVision/SwingVision 风格）](https://huggingface.co/Bot-Derpy/racquet-sports-analyzer/blob/7cfe0f49afae14fb5361e578fc1fe07f887bc45b/README.md?code=true#1)、[CoachAI/CoachBox](https://www.nstc.gov.tw/nstc/attachments/cb891ddd-7246-4efa-a65b-c0aab7bc4876#1#1#1) | 15 种球种分类、球员追踪、带标注视频、战术统计可视化、3D 姿态/智能球场 | 只有球轨迹/回合/击球数 + 落点/步法/姿态；无球种、球员身份、标注视频、战术建议 | 先做「球种统计 + 带标注视频 + 分享」，再谈战术板 |
| [Strava](https://play.google.com/store/apps/details?id=com.strava) | 动态流、Kudos、Segment 排行榜、挑战赛、俱乐部、设备同步 | 无动态流/点赞/挑战/连续打卡/设备数据 | 用最轻的社交数据（徽章/连胜/挑战）换留存 |

**三点结论**：① 校园赛道壁垒在「组织者工具 + 校园身份/履约」，不是内容量，不必模仿中羽在线做资讯/装备库；② 留存主要靠「等级、战绩、H2H、成就」这些低成本数据资产；③ AI 只有变成「可分享的剪辑 + 球种解读」才有传播价值，纯统计页拉新有限。

## 三、新功能建议（按「用户价值 × 实现成本」排序）

> 原则：不重复已实现功能；优先校园真实痛点（社团/体育课/院系联赛）、组织者效率、场馆履约、留存与分享。工作量：S < 1 天，M 1–3 天，L 1–2 周（按 1 名全栈估算）。

### P0：高价值、低成本（先做，1 周内可全部落地）

| # | 功能（价值） | 目标用户与场景 | 核心交互（页面/入口） | 数据模型与 API 改动 | 复用现有模块 | 量 | 风险与依赖 |
|---|---|---|---|---|---|---|---|
| F1 | 通知深链修复 + 「我的预约」页 + 学期报告入口（止血，直接修 404） | 所有预约者/参赛者；点通知跳转、查预约、看报告 | 新页 `web/src/app/bookings/page.tsx`；`web/src/lib/notify.ts:53` 改链；导航用户菜单 + `app/users/[id]` 加 `/report` 入口 | 无 schema；页面 Server Component 直接调 `myBookings()`/`myWaitlist()`；取消复用 `DELETE /api/bookings/[id]`、`DELETE /api/waitlist/[id]` | `web/src/lib/booking.ts`、`web/src/app/venues/[id]/booking-board.tsx`、`web/src/lib/notify.ts` | S | 历史通知仍存旧链接需兼容；「我的预约」与看板内区块重复，保留看板即可 |
| F2 | 赛事公告 + 定向群发（组织者最高频诉求） | 组织者（社团/院系/体育课）发变更、集合、赛程调整 | `manage-client.tsx` 增「公告」编辑；赛事详情页顶部公告卡；发布后写通知 | 新 `model Announcement { id, tournamentId, authorId, title, body, pinned, createdAt }`；`POST/GET /api/tournaments/[id]/announcements`；`NotifyType` 增 `ANNOUNCEMENT`，`db.notification.createMany` 发给有效报名者 | `web/src/lib/notify.ts`、`web/src/lib/tournament/dto.ts`、`web/src/app/tournaments/[id]/page.tsx` | S | 群发 N 条写放大（用 createMany）；无邮件/微信触达时公告可能没人看 |
| F3 | 赛事/榜单分享卡（OG + 动态分享图） | 参赛者/组织者分享到班级群、朋友圈 | `app/tournaments/[id]`、`app/leaderboard` 加 `generateMetadata`；新增 `app/api/og/route.tsx`（next/og ImageResponse）；补 `app/sitemap.ts`、`app/robots.ts`、`layout.tsx` 的 `metadataBase` | 无 schema；OG 图输入 tournamentId/board 参数 | `web/src/lib/poster.ts`（冠军/比分数据）、`web/src/app/tournaments/[id]/poster-generator.tsx` | S | Next 16 元数据约定需先读 `web/node_modules/next/dist/docs`（AGENTS.md 要求）；中文字体加载 |
| F4 | 成就/连胜/出勤徽章 | 学生：让「约球—比赛—分析」有正反馈；组织者：活跃度激励 | 个人主页与学期报告增加徽章墙；比赛完赛/预约到场/连续周活动触发 | 先纯计算 `web/src/lib/achievements.ts`（首胜、10 战、3/5 连胜、学期全勤、分析达人）；需要历史快照再加 `model UserBadge { userId, code, earnedAt }` | `web/src/lib/profile.ts`、`web/src/lib/report.ts`、`web/src/lib/leaderboard.ts` | S | 纯计算会因规则变更重写历史；需要与 F10 信用/签到口径一致 |
| F5 | H2H 对手记录与「我打得过谁」 | 学生约球前查对手、组织者排种子；对标中羽 H2H | 个人主页加「交手记录」区块或 `app/users/[id]/h2h/page.tsx`；支持 `?vs=userId` | 无 schema；`GET /api/users/[id]/h2h?vs=` 聚合 `Match`（按双方 Team 的 player1Id/player2Id 匹配），比分用 `replayMatch` 还原 | `web/src/lib/scoring/engine.ts`、`web/src/lib/profile.ts`、`web/src/app/users/[id]/page.tsx` | S | 双打换搭档/团体赛口径要说明；跨赛事同名队识别 |
| F6 | 场馆利用率与预约统计看板 | 场馆管理员/体育部：考试周调整开放、评估供需 | 新页 `app/venues/[id]/stats`（管理员）；日/周/时段热力图 + 可导出 | 无 schema；`GET /api/venues/[id]/stats?from&to`（`booking.groupBy`）；`GET /api/venues/[id]/stats/export` | `web/src/lib/export.ts`（ExcelJS）、`web/src/lib/booking.ts`、`web/src/app/venues/settings` | S–M | 当前取消即删 → 统计有偏，需与 F10 同做；SQLite 聚合在小数据量无碍 |
| F7 | 报名截止/人数上限硬校验（现有字段真正生效） | 组织者：不再手动盯报名数 | 报名接口失败提示；manage 页可一键「特批」 | 无 schema；`web/src/app/api/tournaments/[id]/register/route.ts` 增加 deadline 与有效报名数校验；`Tournament` 可选加 `enforceLimits Boolean @default(true)` | `web/src/app/api/tournaments/[id]/registrations/route.ts`、`web/src/app/api/tournaments/[id]/register/route.ts` | S | 组织者可能依赖手动关报名，需保留特批开关 |

### P1：中价值、中成本（下一迭代主力）

| # | 功能（价值） | 目标用户与场景 | 核心交互（页面/入口） | 数据模型与 API 改动 | 复用现有模块 | 量 | 风险与依赖 |
|---|---|---|---|---|---|---|---|
| F8 | 报名名册 Excel 批量导入 + 认领（组织者效率 #1） | 院系联赛/体育课：几十人 Excel 名单，避免逐个注册 | manage 页「导入名单」上传 + 模板下载 + 逐行错误回显；未注册者发认领链接 | 新 `model RosterEntry { id, tournamentId, name, studentId, partnerStudentId, side, status, claimToken, userId? }`；`POST /api/tournaments/[id]/registrations/import`、`GET .../template`、`POST /api/roster/[token]/claim` | `web/src/lib/export.ts`（ExcelJS 解析模板）、现有报名审核 `manage-client.tsx`、`web/src/lib/tournament/team.ts` | M | 学号/重名/重复导入幂等；导入即建号有隐私风险，优先「名册 + 认领」 |
| F9 | 自动排期：比赛时间槽 + 场馆冲突提示 | 组织者：赛程只有轮次+场地号，现场靠喊；参赛者要知道几点到 | manage 页排期参数（开赛时间/每场时长/午休）；赛程 tab 与 `/live` 显示时间；拖动调整 | `Match` 加 `scheduledAt DateTime?`；`Tournament` 加 `slotMinutes Int @default(30)`、`dayStart String`、`dayEnd String`、`breakWindows String`；扩展 `web/src/lib/scheduling/schedule.ts` 的 `assignCourts` 为 `assignSlots`；`generate.ts:145-150` 写入 | `web/src/lib/scheduling/*`、`web/src/lib/tournament/generate.ts`、`web/src/app/tournaments/[id]/manage`、`/live` | M | 与 `Booking` 场地预约抢场地（先警告不阻断）；跨天/时区；改时间需并发控制 |
| F10 | 预约履约闭环：取消时限 + 爽约信用分 + 扫码核销 | 场馆/体育部：解决占坑、爽约，参考[首师大规则](https://tyjxyjb.cnu.edu.cn/docs/2025-05/79edcc000f664b89bcb5349c4a4aee36.docx#1#1#1) | 看板显示可取消截止时间；预约成功弹核销二维码；管理员扫码或本人输码；违规暂停预约并提示 | `Booking` 加 `status`（ACTIVE/CANCELLED/NO_SHOW/COMPLETED）、`checkedInAt`、`cancelReason`；`User` 加 `creditScore Int @default(100)`、`bookingBanUntil DateTime?`；`lib/booking.ts:202` 取消改为置状态；新增 `POST /api/bookings/[id]/checkin`、`POST /api/venues/[id]/checkin/scan`；读取时扫描过期未核销（复刻 `scanNotifications` 懒扫描） | `web/src/lib/booking.ts`、`web/src/lib/notify.ts`、`web/src/app/venues/[id]/booking-board.tsx`、候补递补 `processWaitlist` | M | 历史预约无状态；误判需申诉入口；规则需场馆页可配；无 cron 时靠读取扫描 |
| F11 | 裁判角色 + 多端记分（并发保护） | 赛事现场：裁判长 + 多块场地同时记分，手机/平板并行 | `manage` 页邀请裁判；记分台展示版本冲突提示；支持 SSE 实时刷新替代 5s 轮询 | `Match` 加 `version Int @default(0)`；新 `model TournamentOfficial { tournamentId, userId, role(REFEREE/SCORER), createdAt }`；`PATCH /api/matches/[id]` 接收 `expectedVersion`，`updateMany({where:{id,version}})` 失败返回 409；`lib/access.ts` 加 `requireMatchScorer` | `web/src/lib/access.ts`、`web/src/lib/tournament/matchOps.ts`、`web/src/app/tournaments/[id]/score/score-desk.tsx`、`api/chat/*/stream` 的 SSE 模式 | M | 赛事现场弱网需本地队列（先不做）；权限模型扩大；历史 Match 需默认版本 |
| F12 | 球员定级 + 约球匹配（中羽评级校园版） | 学生：找到水平相近的球友；社团：分队/排阵 | 注册后 3 题定级问卷，可改；约球列表按「等级接近 + 时间 + 场馆」排序/筛选 | `User` 加 `skillLevel Int?`（1–9，参考[中羽评级](https://www.baike.com/wikiid/7390678592797032483)）；`Meetup` 加 `minLevel/maxLevel Int?`；`lib/rating.ts` 规则：自评 + 完赛胜率修正 | `web/src/app/meetups/*`、`web/src/lib/social.ts`、`web/src/app/users/[id]/page.tsx` | M | 自评虚高；新手/女生保护；等级通胀，需定期校准 |
| F13 | 赛季制积分榜（Season + 最佳 N 站 + 院系筛选） | 学期制校园：现在总榜是历史累计，新生永远排不上；参考 BWF「只计最佳成绩」 | 积分榜加赛季切换、院系/年级筛选；新增「本赛季」默认视图 | 新 `model Season { id, name, startAt, endAt, status }`；`Tournament` 加 `seasonId?`、`level String`；`web/src/lib/leaderboard.ts` 增加 season 过滤与 bestN 重算；`/leaderboard?season=` | `web/src/lib/leaderboard.ts`、`web/src/app/leaderboard/page.tsx`、`web/src/lib/report.ts` | M | 历史数据回填；口径要向学生解释清楚；分站等级需要运营定义 |
| F14 | 俱乐部/院系球队实体（中羽联核心能力轻量版） | 社团/院系队：固定成员、固定活动、队内积分与约球 | `/clubs`、`/clubs/[id]`（成员、活动、战绩、申请加入）；约球/赛事可挂靠俱乐部 | 新 `model Club { id, name, college, logoPath, ownerId, createdAt }`、`model ClubMember { clubId, userId, role, joinedAt }`；`Meetup.clubId?`、`Tournament.organizerClubId?`；`/api/clubs/*` | `web/src/app/friends`、`web/src/lib/social.ts`、`web/src/lib/notify.ts`、`web/src/app/meetups` | M–L | 与好友/私聊关系叠加；权限模型复杂；先做「院系队」可降到 M |
| F15 | 赛事日历与订阅提醒 | 学生/观众：关注赛事，开赛/报名提醒；对标中羽赛事订阅 | 新页 `/calendar` 月视图；赛事页「订阅」；通知中心新增赛事提醒 | 新 `model TournamentFollow { userId, tournamentId, notifyOn, createdAt }`；`NotifyType` 增 `TOURNAMENT_OPEN/TOURNAMENT_START`；读取时扫描（复用 `scanNotifications`） | `web/src/lib/notify.ts`、`web/src/app/tournaments/*`、`web/src/app/notifications` | S–M | 提醒去重与时区；没有赛事时页面空 |

### P2：战略性/高成本（有条件再做）

| # | 功能（价值） | 目标用户与场景 | 核心交互（页面/入口） | 数据模型与 API 改动 | 复用现有模块 | 量 | 风险与依赖 |
|---|---|---|---|---|---|---|---|
| F16 | AI 集锦分享到社区（UGC 轻量流） | 学生：把精彩回合发到班级群/社区；增长 | 分析页「分享到社区」→ 自动发帖带视频卡；`/forum` 或新 `/highlights` 流；点赞 | `AnalysisTask` 加 `visibility`；新 `model Highlight { id, analysisTaskId, userId, caption, likes, createdAt }` 或复用 `Post` + `mediaPath`；新增 `model Like { targetType, targetId, userId }` | `web/src/app/forum`、`web/src/app/analysis/[id]`、`ai/clips.py` | M | 需先做转码/缩略图/内容审核；他人入镜需授权；存储成本 |
| F17 | AI 增强：击球类型识别 + 带标注视频 + 战术板 | 校队/进阶球友：看清自己怎么打；对标 PBVision/CoachAI | 分析页新增球种分布图、战术热图、可下载标注视频；附教练点评位 | 无 schema（结果写 `AnalysisTask.result` JSON）；`ai/pipeline.py` 增加 shot classifier（先规则/轻量模型：高远/杀/吊/网前/平抽），`ai/clips.py` 输出 `annotated.mp4`；新路由 `GET /api/analysis/[id]/download?type=annotated` | `ai/insights.py`（标定/热图/姿态）、`web/src/app/analysis/[id]/analysis-view.tsx`、`web/src/app/api/media/[...path]` | L | 精度需标注数据；GPU/CPU 耗时；第三方权重许可；模型版本管理 |
| F18 | 报名费/AA 收款与订单（商业化） | 院系联赛收取报名费、社团 AA 场地费 | 报名时显示费用；线下/转账后管理员确认；订单列表与对账导出 | `Tournament.feeCents Int @default(0)`；新 `model Order { id, userId, tournamentId/meetupId, amountCents, status(UNPAID/PAID/REFUNDED), paidAt, note }`；`/api/orders/*`、导出 | `web/src/lib/export.ts`、`web/src/lib/notify.ts`、`manage-client.tsx` | L | 支付合规/退款/对账重；无第三方支付时仅"登记"；建议先线下 |
| F19 | 赞助/广告位（运营） | 社团拉赞助、学校活动宣传 | 首页/比分墙/海报底部可配赞助 logo 与文案 | 新 `model Sponsor { id, name, logoPath, url, placement, startAt, endAt, active }`；管理员 CRUD；页面按位读取 | `web/src/app/page.tsx`、`web/src/app/tournaments/[id]/live`、`web/src/lib/poster.ts` | S | 无运营团队时是空转；需审核外链 |

**关键实现拆解（挑 4 条最容易落地的）**

- F1（半天）：新建 `web/src/app/bookings/page.tsx` 调 `myBookings()` + `myWaitlist()`（`web/src/lib/booking.ts`），把 `web/src/lib/notify.ts:53` 的 `/bookings` 变成真实页面即修复 404；`/report` 入口加在 `web/src/app/layout.tsx` 用户菜单与 `web/src/app/users/[id]/page.tsx`。
- F8（2–3 天）：模板用 ExcelJS 生成（列：姓名/学号/项目/搭档学号/代表队），`POST /api/tournaments/[id]/registrations/import` 解析后写 `RosterEntry`，逐行返回错误（学号重复/项目冲突/超编）；认领链接 `POST /api/roster/[token]/claim` 生成 `Registration`，避免给未注册学生硬建账号。
- F9（2–3 天）：`Match.scheduledAt` 是关键；`assignCourts` 已按「轮次→场地号」分配，只需在轮次内按 `slotMinutes` 递推时间并写入 `scheduledAt`；在 `web/src/app/venues/[id]/booking-board.tsx` 同款网格上叠加赛事占用即可看到冲突。
- F10（3–5 天）：先改 `Booking.status`（取消不再 delete，`web/src/lib/booking.ts:202`），再做核销端点与读取时扫描；规则参数放 `Venue`（`cancelDeadlineMinutes`、`noShowLimitPerWeek`、`banDays`），避免写死；与候补递补 `processWaitlist` 保持同事务语义。

## 四、工程化/部署建议（10 条左右）

| # | 主题 | 现状（证据） | 可执行建议 | 优先级/成本 |
|---|---|---|---|---|
| E1 | CI 门禁 | 无 `.github/`，lint/test/build 全靠本地脚本 | GitHub Actions：`web` job = `npm ci → prisma generate → tsc --noEmit → eslint → vitest → next build`；`ai` job = `pip install -r → 语法/单测`；`smoke` job 用临时 `DATABASE_URL=file:./ci.db` 与临时 `MEDIA_DIR` 跑 `seed` + `smoke1-7`（smoke3/5 依赖 AI 服务则跳过或起服务） | P0 / 0.5–1d |
| E2 | Docker 编排 | 无 Dockerfile/compose（Roadmap 明列未完成） | `web` 多阶段构建（Next `output: 'standalone'`）+ `ai` 镜像 + `docker-compose.yml`：`web`、`ai`、可选 `nginx`，volume 挂 `web/prisma` 与 `web/media`，`env_file`，healthcheck 用 AI `/healthz` + 新增 web `/api/healthz`；GPU 用 compose `profiles` 隔离 | P0 / 1–2d |
| E3 | 备份/恢复 | 无脚本；`dev.db` 与 `media/`（本地 115MB/583 文件）是全部资产 | `web/scripts/backup.mjs`：SQLite `.backup`（或 WAL checkpoint 后复制）+ `media/` rsync → 时间戳目录，保留 7 日/4 周；cron 每日；每季度做一次恢复演练；可选 litestream 连续备份到对象存储 | P0 / 0.5d |
| E4 | 监控告警 | 无 web 健康检查；AI 仅 `/healthz`；无错误上报 | 新增 `GET /api/healthz`（`SELECT 1` + `aiHealthz()`）；Sentry（`@sentry/nextjs` + `sentry-sdk`）；Uptime Kuma 外探；告警规则：5xx 比例、磁盘 >85%、`AnalysisTask` QUEUED/PROCESSING 超 30min、媒体目录增长异常 | P1 / 1d |
| E5 | 结构化日志/审计 | 仅 `console.*`；管理员操作无留痕 | 引入 pino，注入 `requestId`，记录 route/status/耗时/用户 id 哈希（学号不落日志）；新增 `AuditLog { actorId, action, targetType, targetId, detail, createdAt }` 覆盖报名审核、移除报名、取消他人预约、场馆设置、群发公告 | P1 / 1–2d |
| E6 | 限流升级 | `web/src/lib/ratelimit.ts` 是进程内 Map，只覆盖 6/38 个写接口；上传/预约/发帖无限流 | 抽 `RateLimiter` 接口，单机继续内存、多实例接 Redis；给 `/api/analysis/upload`、`/api/venues/[id]/bookings`、`/api/forum/posts`、`/api/meetups` 加 per-user 限额；登录/注册保持现有双维度 | P1 / 0.5d |
| E7 | 媒体存储/转码/CDN | 上传 `req.formData()` 全量缓冲 200MB；`/api/media` Range 用 `readFile` 整文件；视频经 Next 直接出流量 | 上传改直传对象存储（MinIO/S3 + 预签名）；ffmpeg 转 H.264/AAC + 缩略图 + HLS；`/api/media` 改 302 到签名 URL 或 Nginx `X-Accel-Redirect`；加保留策略（默认 90 天/按用户配额） | P1–P2 / 3–5d |
| E8 | SQLite→Postgres 时机 | SQLite 单写、事务短、当前用户量小；Prisma 18 model 迁移完整 | 触发条件：多实例部署 / 出现 `database is locked` 或长事务 >200ms / 并发写明显 / 需要复杂统计。切换步骤：staging 改 `provider = "postgresql"` → `prisma migrate diff` → 数据导入脚本 → 双跑验证；**不建议现在做** | P2 / 3–5d |
| E9 | E2E 测试 | 7 个 `scripts/smoke*.mjs` 需真实服务+真实 DB，部分脚本会清理数据 | 逐步迁 Playwright（`e2e/` + `playwright.config.ts`），用独立测试库和临时媒体目录；保留 smoke 作快速冒烟；CI 里两者都要可重复 | P1 / 2–3d |
| E10 | PWA/移动端 | 无 manifest/Service Worker/图标；记分台与看板是手机主场景 | 加 `app/manifest.ts`、图标、Service Worker（比分墙离线壳 + 静态资源缓存）；移动端记分按钮加大、防误触；微信内分享用 JS-SDK 配 `og` | P1 / 1–2d |
| E11 | 小程序/统一身份认证 | Roadmap 未做；当前只有邮箱密码 | 先 H5/PWA + 微信内嵌（零客户端成本）；再评估小程序（预约、比分墙、通知 3 页）；统一认证走 OIDC/CAS：`User` 加 `campusId`，保留本地密码兼容，对接学校门户 | P2 / L |
| E12 | 开源社区/文档 | 无 CONTRIBUTING/Issue 模板/CHANGELOG；`web/README.md` 是脚手架模板，`ai/README.md` 有矛盾描述 | 补 CONTRIBUTING、CODE_OF_CONDUCT、SECURITY.md、Issue/PR 模板、CHANGELOG（Keep a Changelog）、语义化版本 tag；README 增「已实现/未实现」矩阵；加 Dependabot/CodeQL | P1 / 1–2d |

**成本估算（单校 1000–3000 师生）**：1 台 2C4G 云主机跑 web + 1 台 4C8G 跑 AI（CPU 追踪，按需 GPU）≈ ¥150–300/月；100GB 对象存储/备份 ≈ ¥10–30/月；出网带宽按 5Mbps 峰值 ≈ ¥50–100/月；GPU 租用（可选 TrackNet）≈ ¥2–5/小时。相比学校采购的赛事/场馆系统（通常年费数万），成本优势明显。

## 五、下一迭代建议（P0/P1/P2）

1. **P0 止血（1–2 天）**：修通知 `/bookings` 死链、补「我的预约」页与 `/report` 入口、让报名截止/人数上限真正生效（F1/F7）——这些是用户当天就能遇到的缺陷，修完立刻降低客服成本。
2. **P0 工程底座（2–3 天）**：GitHub Actions（lint/tsc/vitest/build/smoke）+ Docker Compose + 备份脚本（E1/E2/E3）——项目已宣称开源，没有 CI 与一键部署会持续消耗维护者。
3. **P1 组织者效率（4–6 天）**：Excel 批量导入名单 + 自动排期时间槽（F8/F9）——对应 README 开篇「报名、抽签编排、场地排期没有顺手工具」的核心痛点，是留存组织者的关键。
4. **P1 场馆履约（4–6 天）**：取消时限 + 爽约信用分 + 扫码核销 + 利用率看板（F10/F6）——校园场馆管理规则刚需，也是与中羽/约球 App 的差异化。
5. **P2 留存与增长（1–2 周）**：球员定级 + 约球匹配 + 赛季积分/成就（F12/F13/F4）——先有稳定赛事与预约数据，再做等级与榜单，避免冷启动无数据。

## 六、不建议现在做的事（避免过度设计）

1. **立刻迁 Postgres / 多副本 / 读写分离**：当前是单校自托管、写并发低，SQLite + Prisma 的简单性正是优势；出现 E8 的触发条件再迁。
2. **K8s、微服务拆分、消息队列（Kafka/RabbitMQ）**：单机 Compose 足够；AI 分析用「DB 任务表 + 进程内工作线程 + 并发上限」即可，先别引入额外中间件。
3. **微信小程序原生重写**：先做 PWA/H5 + 微信内分享，验证留存后再投小程序；现有 53 个 API 可直接复用。
4. **在线支付/会员/报名费**：涉及合规、退款、对账，且校园赛金额小；先做「费用登记 + 线下确认」，别自研支付。
5. **自研复杂 AI（球种分类/3D 重建/多机位）**：需要标注数据与算力，先评估开源权重（TrackNetV3 已验证）+ 轻量规则球种，ROI 未验证前不投入。
6. **推荐算法/信息流**：约球与视频量还不足以训练推荐；先做规则排序（等级接近、时间、场地）。
7. **全量 i18n/多语言**：用户是中文校园师生，国际化会拖慢所有文案迭代；等有留学生/国际项目再做。
8. **二手交易/装备库/资讯内容**：这是中羽在线的强项，与校园组织工具壁垒无关，投入产出比低。
9. **硬件联动（门禁/灯光/发球机/智能球拍）**：依赖场馆改造与设备采购，不是软件团队能闭环的事；先做扫码核销即可。
10. **完整 RBAC/SSO/审计体系先于核心留存**：当前「ADMIN + 赛事组织者 + 裁判」三级足够；SSO 等学校统一认证排期明确后再做。
11. **大规模 UI 重构/自建 design system**：现有 Tailwind + `web/src/components/ui.tsx` 已统一风格，功能迭代优先。
12. **自建视频 CDN/转码集群**：先用 ffmpeg 单机转码 + Nginx 反代，规模上来再谈。

---

**方法与局限**：本次为只读审查，未启动 web/AI 服务，未运行 smoke 与 E2E；`vitest` 在本机沙箱因 worker `spawn EPERM` 未执行（需 CI 复核）；构建/lint 结论来自审查现场日志。竞品信息来自 2026-12 公开检索，仅作方向参考，不代表对方最新版本。所有功能建议的落点均可在现有 `web/src`（页面/API/lib）与 `web/prisma/schema.prisma` 上增量实现，无需推翻现有架构。
