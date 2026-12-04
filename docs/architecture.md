# 羽你有约 · 架构说明

> 面向维护者的技术架构文档。内容以仓库当前源码为准（核对范围：`web/`、`ai/`、`web/prisma/`）；接口级细节见 [API 参考](api.md)，部署与运维见 `docs/deployment.md`，AI 服务细节见 [ai/README.md](../ai/README.md)。

## 1. 总览与部署拓扑

「羽你有约」是面向校园的羽毛球平台，由两个可独立部署的进程组成：

```
浏览器（桌面/手机）
   │ HTTPS（可选 Nginx 反向代理）
   ▼
┌──────────────────────────────┐        ┌──────────────────────────────┐
│ web/  Next.js 16 App Router  │  HTTP  │ ai/  FastAPI 分析服务         │
│  - 页面（RSC）+ /api Route    │───────▶│  - /healthz /analyze          │
│  - 业务 lib + Prisma         │  X-AI  │    /calibrate                │
│  - 本地 JWT 会话（Cookie）    │  Token │  - OpenCV/MediaPipe/ffmpeg   │
└──────────┬───────────────────┘        └──────────┬───────────────────┘
           │ 读写（单写入方）                        │ 只读上传视频 / 只写媒体产物
           ▼                                        ▼
   web/prisma/dev.db（SQLite）            web/media/（共享媒体目录）
```

- **web**：唯一业务数据库写入方；页面与 API 同进程。生产用 `next build` + `next start`（或 `next dev` 开发）。
- **ai**：不直接访问业务数据库，避免 SQLite 双写锁竞争；通过 HTTP 回调把进度/结果交给 web 持久化（见 §4.2）。
- **媒体目录**：`MEDIA_DIR`（默认 `web/media`）由 web 与 ai 共同指向同一位置；ai 只读 `uploads/`，写任务子目录（片段/热图/标定产物）。
- **会话**：无外部 IdP，JWT 存 HttpOnly Cookie，服务端不维护会话表（吊销依赖数据库 `sessionVersion`，见 §5）。
- 仓库内**没有** Docker 编排与 CI 配置；数据库为单文件 SQLite，备份即备份 `dev.db` 文件。

## 2. 技术栈与版本

| 层 | 技术 | 版本/说明（以 `package.json` 为准） |
|---|---|---|
| Web 框架 | Next.js（App Router + Turbopack） | 16.4.6 |
| UI | React / React DOM | 19.3.0 |
| 语言 | TypeScript | 5.x，`strict: true` |
| 样式 | Tailwind CSS（`@tailwindcss/turbopack`） | 4.3.3 |
| ORM/DB | Prisma / SQLite | Prisma ^6.19.3，schema 固定 `provider = "sqlite"` |
| 会话 | jose（HS256 JWT） | ^6.2.18 |
| 口令 | bcryptjs | ^3.0.3 |
| Excel 导出 | exceljs | ^4.4.0 |
| 二维码 | qrcode.react | ^4.2.0 |
| 单测 | vitest（node 环境） | ^5.1.2 |
| Lint | eslint + eslint-config-next | 9.x / 16.4.6 |
| AI 服务 | Python | 3.11 |
| AI 框架 | FastAPI + uvicorn | fastapi>=0.110，uvicorn[standard]>=0.29 |
| 视觉 | OpenCV(headless) / MediaPipe / numpy | opencv>=4.9 / mediapipe==0.10.14 / numpy>=1.26 |
| 可选追踪 | TrackNetV3（PyTorch） | torch>=2.0 + 官方 vendor/权重，默认不启用 |
| 剪辑 | ffmpeg（系统外部依赖） | 缺失时自动降级为纯统计 |

## 3. 目录结构与模块职责

```
web/
  src/app/                 页面（Server Component 为主）+ /api/**/route.ts（59 文件 73 方法）
    layout.tsx             全局导航/元数据（导航未读数、移动端导航）
    api/**                 各业务 Route Handler（统一 ok/fail 响应）
    <page>/page.tsx        32 个页面；31 个服务端页面 `export const dynamic = 'force-dynamic'`，
                           `register/page.tsx` 为纯客户端页（无该导出）
  src/components/          9 个通用组件（ui.tsx、match-row、standings-table、share-card 等）
  src/lib/                 业务与服务层（34 个源文件 + 12 个 *.test.ts）
    scoring/               计分引擎：rules（BWF 预设）、engine（逐分回放）、walkover（弃权比分）
    scheduling/            roundRobin（贝格尔）、knockout（种子/对阵表）、grouping（蛇形分组/出线）、
                           schedule（场地分配）、standings（名次）
    tournament/            generate（赛程生成）、matchOps（记分/悔分/判负/场地）、team（团体赛排阵）、dto（DTO 与赛事聚合）
    auth.ts / access.ts    会话签发校验、角色/组织者鉴权
    api.ts                 ok/fail 响应、rejectLargeBody 请求体预检
    ratelimit.ts           内存滑动窗口限流、clientIp
    db.ts                  PrismaClient 单例（globalThis 复用）
    booking.ts             场地预约/候补/周期预约（事务 + 触发器兜底）
    notify.ts              站内通知（事件推送 + 读取时扫描）
    leaderboard.ts         积分榜（总榜/单打/双打组合/团体）
    profile.ts / report.ts 个人主页战绩、学期报告
    achievements.ts / h2h.ts 成就徽章、交手记录
    venue-stats.ts         场馆利用率统计
    export.ts              Excel 导出（赛事成绩册/预约记录/场馆统计）
    media-serve.ts         媒体文件流（Content-Type + Range）
    ai.ts                  AI 服务对接（SSRF 防护/健康检查/调度/回调令牌校验）
    social.ts / chat-events.ts / meetup.ts / poster.ts / labels.ts / client.ts
  prisma/                  schema.prisma（19 模型）、migrations/（11 个）、seed.ts（演示数据/生产管理员）
  scripts/                 smoke.mjs … smoke7.mjs（7 套端到端）、demo-live.mjs
ai/
  main.py                  FastAPI 入口：鉴权、并发/时长闸门、线程调度、回调
  pipeline.py              管线编排：探测→追踪→回合→击球→击球类型→剪辑→标注→result.json
  detector.py              TrackNetV3 适配器（可选，失败回退 SimpleDetector）
  shots.py                 击球类型分类 + 战术板（纯规则、无 I/O）
  annotate.py              标注视频生成（轨迹渐隐 + 击球标签，H.264）
  clips.py                 回合片段 + 集锦（ffmpeg）
  insights.py              三期洞察：四点标定→单应性→热图/步法/姿态
  tests/make_test_video.py 合成测试视频生成器（无 pytest 测试套件）
```

依赖方向：页面与 Route Handler → `lib/*` → Prisma/文件系统；`lib` 不反向依赖页面。纯算法模块（scoring/scheduling/leaderboard 等）与 I/O 解耦，是单测主体。

## 4. 请求生命周期

### 4.1 浏览器请求

1. **首屏**：请求命中 `app/**/page.tsx` 的 Server Component；页面直接 `await` 业务 lib（如 `loadTournamentBundle`、`computeLeaderboard`、`getProfileData`），lib 经 Prisma 读 SQLite，最后渲染 RSC 流式 HTML。认证页面用 `getCurrentUser()` 判空后 `redirect('/login?next=...')`（7 个页面显式守卫）。
2. **交互**：客户端组件经 `lib/client.ts` 的 `api()`（`cache: 'no-store'`）调用 Route Handler；Route Handler 校验会话 → 校验参数/权限 → 调 lib → 返回 `{ ok:true, data }` / `{ ok:false, error }`。
3. **实时**：私聊用 SSE（`/api/chat/{userId}/stream`，同实例 EventEmitter 即时推送 + 5 秒轮询兜底）；通知铃铛、比分墙用轮询。
4. **异常**：业务可预期错误被转换为 `fail(message, status)`；未捕获异常交由 Next.js 返回 500。媒体与 Excel 导出是仅有的二进制响应，不走统一 JSON 包装。

### 4.2 AI 分析任务流

```
用户上传（POST /api/analysis/upload，multipart，≤200MB）
  → 建 AnalysisTask(QUEUED) → 视频落盘 MEDIA_DIR/uploads/{taskId}{ext}
  → lib/ai.dispatchTask：GET /healthz 探活 → POST {AI_SERVICE_URL}/analyze（X-AI-Token）
  → ai 线程池（全局信号量，默认并发 1）：probe → track_ball → detect_rallies → count_hits
      → shots/tactical → clips（ffmpeg，失败降级）→ annotate（默认开启，失败降级）
      → 写 task 目录 result.json/trajectory.json/first-frame.jpg
  → 每次阶段/进度变化 PATCH {WEB_BASE_URL}/api/analysis/{taskId}（X-AI-Token）
      body: { status: PROCESSING|DONE|FAILED, progress?, error?, result? }
  → web 更新 AnalysisTask.status/progress/result（result 以 JSON 字符串存储）
  → 前端轮询任务详情；视频/片段/热图经 GET /api/media/... 鉴权后流式播放
  → 可选：POST /api/analysis/{id}/calibrate 转发 4 角点 → ai /calibrate（result.json 合并 calibration/heatmap/footwork/pose）→ 再回调 DONE
```

关键约束：回调带 10MB 请求体上限；进度回调去抖（同阶段进度前进 ≥2% 才发），连续失败 3 次停止回调；AI 不写业务库，web 是唯一写入方。

## 5. 认证与授权

### 5.1 会话机制

- **令牌**：JWT，`HS256`，claim 为 `uid`（用户 id）与 `sv`（会话版本），有效期 7 天。
- **Cookie**：名 `session`；`HttpOnly`、`SameSite=Lax`、`Path=/`、`maxAge=7 天`；`Secure` 按三级优先级解析——`COOKIE_SECURE=true/false`（显式）> `WEB_BASE_URL` 是否 https > `NODE_ENV==='production'`（HTTP 内网部署必须显式设 false，否则登录态不生效）。
- **密钥**：`SESSION_SECRET`；生产缺失时 `secretKey()` 直接抛错（拒绝弱密钥上线），开发回退固定 dev 值。
- **校验**：`readSession()` 解 JWT → `getCurrentUser()` 再查库比对 `User.sessionVersion`；库中版本与 `sv` 不一致即视为未登录（篡改/吊销）。
- **吊销**：改密（`/api/auth/password`）与「退出所有设备」（`/api/auth/logout-all`）把 `sessionVersion +1`；当前设备用新版本重签 Cookie，其它设备旧 token 立即失效。旧 token 缺 `sv` 时按 0 兼容（存量登录不误踢）。
- **登录限流**（见 §10）与「用户不存在也执行一次 bcrypt 比较」用于削弱时序侧信道。

### 5.2 角色模型

| 角色 | 判定方式 | 权限范围 |
|---|---|---|
| 匿名 | 无有效 Cookie | 公开页面与公开接口（见 API 文档「公开接口清单」） |
| USER | `User.role = 'USER'`（注册默认） | 登录态业务：报名、预约、约球、发帖、好友/私聊、上传分析等 |
| ADMIN | `User.role = 'ADMIN'`（仅 seed 按 `ADMIN_EMAIL` 初始化） | 场馆设置与利用率、预约/周期审批与导出、媒体兜底可见、代组织者操作 |
| 赛事组织者 | `Tournament.organizerId === user.id` | 该赛事的报名审核、赛程生成、记分、公告、导出、排阵 |

### 5.3 路由鉴权分类（73 个方法）

| 类别 | 典型接口 | 实现 |
|---|---|---|
| 公开 | 赛事/约球/论坛列表与详情、比分墙、公告列表、场馆看板、注册登录 | 不调用会话 |
| 软公开（匿名返回空值） | `GET /api/auth/me`、`/api/friends/search`、通知未读数、私聊未读总数 | 匿名 200 + 空数据，避免导航轮询 401 |
| 登录 | 预约、候补、约球加入、发帖回帖、好友、私聊、通知、分析上传/列表 | `getCurrentUser()` 空则 401 |
| 登录 + 归属 | 取消预约（本人/管理员）、媒体访问、分析详情（本人/管理员/绑定赛事）、好友申请处理 | 先 401 再 403 |
| 组织者/管理员 | 赛事管理、报名审核、赛程生成、记分、公告写、成绩册导出、排阵 | `requireTournamentAdmin` / `isTournamentAdmin` |
| 管理员 | 场馆设置、场馆统计/导出、预约导出、周期预约审批 | `role === 'ADMIN'` |
| 机器令牌 | `PATCH /api/analysis/{id}`（AI 回调） | `X-AI-Token`，常量时间比较 |
| 内部服务 | ai `/analyze`、`/calibrate` | 同上 `X-AI-Token`；`/healthz` 匿名 |

### 5.4 CSRF 说明

未引入独立 CSRF token，防护依赖：Cookie `SameSite=Lax`（跨站非安全方法不携带会话 Cookie）+ 全部写操作只走 POST/PATCH/DELETE + 服务端同源部署。GET 接口无状态变更。机器回调使用请求头 `X-AI-Token`（非 Cookie），不存在 CSRF 面。**若未来跨站嵌入或把 SameSite 改为 None，必须补 Origin 校验或 CSRF token。**

## 6. 数据模型（19 个模型）

`web/prisma/schema.prisma`，SQLite。按领域分组：

| 分组 | 模型 | 关键字段 | 关系/约束 |
|---|---|---|---|
| 用户与社交 | User | email、passwordHash、studentId?、role、gender、sessionVersion | 邮箱/学号唯一；1-N 关联报名/球队/赛事/分析/预约/帖子/通知等 |
| | Friendship | requesterId、addresseeId、pairKey、status、requestMessage、respondedAt | `pairKey` 无序对唯一（单行双向语义） |
| | DirectMessage | senderId、receiverId、type(text/image/meetup)、meetupId?、content、readAt? | 索引 (sender,receiver)、(receiver,readAt) |
| 赛事 | Tournament | name、type、format、rulesId、courtCount、maxPlayers、groupCount、advancePerGroup、status、organizerId、teamAName/BName | organizer → User；1-N 报名/分组/球队/比赛/分析/公告 |
| | Registration | tournamentId+userId、partnerStudentId?、teamId?、status、seedScore、side? | `@@unique([tournamentId,userId])` |
| | Team | tournamentId、name、player1Id?/player2Id?、seedScore、groupId?、seed | 单打 1 人/双打 2 人；被比赛引用 |
| | Group | tournamentId、name(A/B…) | 小组赛分组 |
| | Match | round、matchIndex、stage(GROUP/KNOCKOUT/TEAM)、homeTeamId?、awayTeamId?、scoreLog、status、winnerTeamId?、nextMatchId?、nextMatchSlot?、courtNo? | `scoreLog` 为逐分 JSON；nextMatchId 无外键（逻辑晋级）；索引 (tournamentId,round) |
| | Announcement | tournamentId、authorId、title、body、pinned | 级联删除；索引 (tournamentId,pinned,createdAt) |
| 场地与预约 | Venue | name、courtCount、openHour、closeHour、maxHoursPerBooking、maxHoursPerUserPerDay | name 唯一；1-N 预约/约球/候补/周期 |
| | Booking | venueId、courtNo、date(YYYY-MM-DD)、startHour、endHour、userId、note | `@@unique([venueId,courtNo,date,startHour])`；索引 date/userId |
| | WaitlistEntry | venueId、courtNo、date、startHour、endHour、userId、status、fulfilledBookingId? | 索引 (venueId,date,status)、userId |
| | RecurringBooking | userId、venueId、courtNo、weekday、startHour、endHour、weeks、startDate、status、result、reviewedById? | 索引 status/userId |
| 社区与通知 | Meetup | hostId、venueId?、courtNo?、date、startHour、endHour、skillLevel、capacity、note | host → User；1-N 参与者 |
| | MeetupParticipant | meetupId、userId | `@@unique([meetupId,userId])` |
| | Post | authorId、category、title、content、pinned、replyCount、lastActivityAt | 索引 lastActivityAt/category |
| | Reply | postId、authorId、content | 级联删除；索引 postId |
| | Notification | userId、type、title、body、link、dedupeKey?、read | `@@unique([userId,dedupeKey])` 防重复；索引 (userId,read) |
| 分析 | AnalysisTask | userId、tournamentId?、matchId?、filename、filePath、status、progress、result(JSON 字符串)、error | 结果以 JSON 文本落库；绑定赛事即公开可见 |

**关键约束/触发器**：

- `Booking` 唯一键只能锁 `startHour`，无法表达 `[startHour,endHour)` 区间相交；迁移 `20261203180000_booking_overlap_trigger` 增加 `Booking_no_overlap_insert/update` 触发器，命中时 `RAISE(ABORT,'booking_overlap')`。Prisma 6 将其映射为 `P2003`，`booking.ts` 同时识别 `P2003` 与 `booking_overlap|SQLITE_CONSTRAINT` 文本，统一转为业务错误。
- `Friendship.pairKey = 两 id 排序拼接`，并发双向申请只会落一条；创建冲突（P2002）时读取既有记录并走「自动互通」分支。
- `Notification.dedupeKey` 与 `[userId,dedupeKey]` 唯一索引保证提醒类通知可重复扫描而不重复插入。
- 所有一级业务外键默认由 Prisma relation 维护；`Match.nextMatchId` 为逻辑外键（生成/悔分时手工接线，不设约束）。

## 7. 迁移策略与 11 个迁移

- 工具：Prisma Migrate（provider sqlite）；新库/已有库升级用 `npx prisma migrate deploy`，改 schema 开发期用 `npx prisma migrate dev`；**已应用迁移不允许修改**。
- 初始化：`npx prisma migrate dev` → `npm run seed`（`seed.ts`；`--demo` 创建演示数据与 `admin@demo.cn`，非 demo 按 `ADMIN_EMAIL`/`ADMIN_PASSWORD` 初始化生产管理员；未设 `ADMIN_PASSWORD` 时生成一次性随机口令并只打印一次）。
- SQLite 限制：新增非空列/改约束采用 Prisma 的「建新表→回填→改名」重建模式；触发器需手写 SQL。

| # | 迁移 | 内容（一句话） |
|---|---|---|
| 1 | `20261128150551_init` | 初始化赛事域：User/Tournament/Registration/Team/Group/Match/AnalysisTask 及邮箱、学号、报名唯一索引。 |
| 2 | `20261128161153_venues_forum_leaderboard` | 新增 Venue/Booking/Post/Reply，重建 AnalysisTask 加 tournamentId/matchId，Booking 加唯一约束与索引。 |
| 3 | `20261129004045_meetups_notifications` | 新增约球（Meetup/MeetupParticipant）与通知（Notification，含 dedupeKey 唯一索引）。 |
| 4 | `20261129012251_venue_settings` | 重建 Venue，新增开放时段与单笔/每人每日预约上限字段。 |
| 5 | `20261129013304_waitlist_recurring_team` | 新增候补与周期预约表；Registration 加 side；重建 Tournament 加团体赛队名与分组出线配置。 |
| 6 | `20261129025514_social_friends_dm` | 新增 Friendship（按方向唯一）与 DirectMessage。 |
| 7 | `20261129111756_friendship_pairkey` | 好友关系改为 pairKey 无序对唯一（回填 pairKey、删除旧唯一约束），杜绝双向并发双记录。 |
| 8 | `20261129113340_friend_request_message` | 重建 Friendship，新增好友申请附言 requestMessage。 |
| 9 | `20261203180000_booking_overlap_trigger` | 新增 Booking 插入/更新两个触发器，数据库层拒绝任意时段区间重叠。 |
| 10 | `20261203180100_user_session_version` | User 新增 sessionVersion（默认 0），支撑改密/全端下线的令牌吊销。 |
| 11 | `20261204090000_announcements` | 新增赛事公告 Announcement 及 (tournamentId,pinned,createdAt) 索引。 |

## 8. 核心业务算法

### 8.1 计分引擎（`lib/scoring`）

- 数据库只存 `scoreLog`（`["home","away",...]` 的 JSON 序列），局分/胜负/技术间歇全部由 `replayMatch` 回放推导——天然支持悔分（pop 后重放），不会出现非法比分状态。
- `isGameOver`：先到 `pointsPerGame` 且净胜 ≥2；平分后拉开 2 分；封顶规则 `hardCap-1` 平后先得 1 分。
- 规则预设 `BWF_15`（默认，15 分/三局两胜/封顶 21/间歇点 8，2027-01-04 起）与 `BWF_21`（21 分/封顶 30/间歇点 11）；业务不硬编码分数，新增规则只需加预设。
- 记分操作（`lib/tournament/matchOps`）：`applyPoint`/`undoPoint`/`resetMatch`/`setWalkover`/`setCourt`；用「`scoreLog`+`status` 条件更新」做乐观锁（最多 5 次重试），成功后再把胜者喂入 `nextMatchId/nextMatchSlot`；悔分仅在下一场未开打时允许，并撤销喂入。仅 `IN_PROGRESS` 赛事可改比分。

### 8.2 编排与排名（`lib/scheduling`、`lib/tournament`）

- **循环赛**：贝格尔（circle method）编排，奇数队自动轮空；多组循环按轮次交错合并为「波次」并行上场。
- **淘汰赛**：`seedOrder` 经典种子排位（size=8 → `[1,8,4,5,2,7,3,6]`，1/2 号种子只可能在决赛相遇），`buildBracket` 生成 2^k 对阵表；首轮轮空由高位种子获得，轮空自动晋级喂入下一轮。物化时逐场创建比赛并接线 `nextMatchId`，双方确定 → `READY`。
- **小组赛+淘汰赛**：`snakeGroups` 蛇形分组（如 8 队 2 组 → A=[0,2,5,7]、B=[1,3,4,6]）；`qualifierSeedOrder` 生成出线排位（组数为奇数时蛇形填充避免同组内战）；小组赛全部结束后 `generateKnockoutStage` 按各组名次生成淘汰赛，缺失名次处轮空。
- **场地分配**：轮次串行推进，同轮比赛按序占 1..courtCount 号场地；超出场地数的场次循环复用（已知限制，数据模型暂无子轮次/时间片）。
- **排名**（`computeStandings`）：胜场 → 净胜局 → 净胜分 → 种子序；弃权（`WALKOVER`）按 `winnerTeamId` 判胜负，比分按规则补记（`walkoverGames`），不虚构逐分记录。
- 生成赛程限制：仅 `REGISTRATION/GROUPING/SCHEDULED` 可生成；重复生成先清空旧抽签（`clearDraw`），单打按报名自动建队，双打未配对者跳过并给 warning；生成后赛事置 `SCHEDULED`。

### 8.3 场地预约双保险（`lib/booking.ts`）

1. **事务内重叠校验**：同一 `venue/court/date` 的 `startHour < newEnd && endHour > newStart` 冲突即拒绝；同时校验每人每日累计时长上限。
2. **数据库兜底**：`@@unique([venueId,courtNo,date,startHour])` 挡完全相同的起始时段；SQLite 触发器挡任意区间相交（并发/多实例下事务查询可能同时通过）。
3. 业务规则：可约未来 14 天；开放时段/单笔上限/每人每日上限取场馆配置（默认 07:00–22:00、单笔 3h、每日 4h）；已开始时段不可取消。
4. **候补**：每时段每人一条、队列上限 10；取消预约后 `processWaitlist` 按先来后到逐个重试 `bookCourt`（失败跳过），成功即通知。
5. **周期预约**：用户提交「每周 X 时 × N 周」（2–20 周，学期窗口 `RECURRING_MAX_DAYS` 默认 182 天）→ 管理员审批；审批用条件更新 `PENDING→APPROVED` 占位防并发双生成，逐周生成，冲突/过期周跳过并记录到 `result`。

### 8.4 积分榜（`lib/leaderboard.ts`）

总榜按个人累计：胜场 → 净胜局 → 净胜分；同时有单打榜、双打组合榜（以组合为单位）、团体榜（以代表队为单位）。局分/得分按真实选手各记一份（双打两人分别累加），弃权场按规则补记比分后计入。页面 `/leaderboard` 由 Server Component 直接调用（**无 `/api/leaderboard` 路由**）；个人主页复用总榜（limit 500）计算排名。

### 8.5 AI 管线与结果 JSON（`ai/`）

- **管线**：`probe`（OpenCV 探测帧率/帧数/分辨率）→ `track_ball`（默认 SimpleDetector：逐帧高亮小目标 + 运动连续性；宽于 `AI_MAX_WIDTH` 先缩放检测再还原到原始坐标；可选 TrackNetV3，失败自动回退）→ `detect_rallies`（轨迹断档切分回合）→ `count_hits`（球速峰值计数，阈值 `max(180, p90*0.5)` 且峰间隔 ≥0.25s）→ `shots/tactical`（纯规则击球分类：高远/杀球/吊球/平抽/网前/未识别，速度按帧宽归一化）→ `clips`（ffmpeg 切回合片段，取最长 5 回合拼 `highlight.mp4`，缺失自动降级）→ `annotate`（默认开启，轨迹渐隐 + 击球标签的 H.264 视频）→ 原子写 `result.json`。
- **结果字段**（`result` 对象）：`detector / clipsAvailable / durationSec / fps / frames / rallyCount / totalHits / totalPlaySec / avgRallySec / longestRally / rallies[] / highlight / shots / tactical / annotatedVideo / annotatedAvailable`；标定后追加 `calibration / heatmap / footwork / pose`。
- **资源限制**：单任务视频 ≤600s（入口 OpenCV 探测，超限 400）；全局并发信号量默认 1（`/analyze` 与 `/calibrate` 共用，超限 429）；`AI_MAX_WIDTH` 默认 1920（320–3840，仅 SimpleDetector）；`AI_ENABLE_ANNOTATED_VIDEO` 默认 true；`/docs` 默认关闭，仅 `AI_ENABLE_DOCS=true` 开启。
- **标定**：`/calibrate` 要求任务已存在 `result.json` 与 `trajectory.json`；4 角点（左上/右上/右下/左下）→ 单应性映射到 6.1m×13.4m 球场（61×134 dm）→ 热图/步法覆盖/姿态快照（MediaPipe），合并回 `result.json`。

## 9. 渲染与缓存策略

- `next.config.ts` 设 `cacheComponents: false`；32 个页面中 31 个服务端页面显式 `force-dynamic`（`register/page.tsx` 为纯客户端表单页），`sitemap.ts` 同样 `force-dynamic`——原因是页面依赖登录态与实时赛况/预约数据。
- 默认 Server Component 取数；交互（记分台、看板、聊天、上传、分享卡）为客户端组件。`lib/client.ts` 的 `api()` 统一 `cache: 'no-store'`。
- 无 ISR/`revalidate` 使用；无服务端图片优化链路（媒体走 `/api/media` 鉴权 + Range 流式）。SEO：`robots.ts`（禁 `/api/`、`/account/`、`/share/`）与 `sitemap.ts`（首页/场馆/积分榜/论坛 + 最近 50 个赛事）。
- 分享海报/分享卡由客户端 Canvas 生成（`components/share-card.tsx`），未用服务端 `ImageResponse`（仓库无中文字体资产）。

## 10. 安全边界

- **输入校验**：无 schema 校验库，各 Route Handler 手写校验（长度、枚举、整数范围、日期格式）；数据经 Prisma 参数化，SQL 注入面小。
- **请求体**：`rejectLargeBody` 仅看 `Content-Length`（缺失放行）；默认 JSON 写接口 1MB；分析视频上传 200MB+1MB 余量；私聊图片 5MB+1MB；AI 回调 10MB。超限 413。
- **限流**（内存滑动窗口，单实例）：登录三层（账号 10/5min、IP+账号 20/min、IP 60/min）、注册 20/10min·IP、改密 5/10min·用户、建赛 5/h、预约相关无全局限流但受业务校验、分析上传 5/10min、调度 30/min、标定 10/min、发帖 5/min、回帖 10/min、约球创建 5/min、加入 10/min、私聊 30/min、图片 10/min、通知全读 60/min、公告 10/min。key 容量上限 5000，超限清理过期后按最久未命中淘汰。
- **上传**：扩展名白名单（视频 mp4/mov/m4v/avi，图片 jpg/png/webp/gif）+ 大小 + 空文件检查；落盘失败回删数据库记录。
- **媒体**：`/api/media/**` 先登录，再按归属鉴权（私聊图仅收发双方；分析媒体仅任务所有者/管理员，绑定赛事者视为公开分享）；`path.resolve` 后强制限定在 `MEDIA_DIR` 内防穿越；Range 解析失败 416。
- **SSRF 纵深防御**：`AI_SERVICE_URL`/回调地址只允许 http(s)，禁凭据/查询/锚点，host 默认仅回环（跨机需 `AI_ALLOWED_HOSTS` 显式放行）；`fetch` 一律 `redirect:'error'`，超时 1.5s（healthz）/5s（调度）/10s（AI 回调）；AI 侧 `videoPath` 必须位于 `MEDIA_DIR/uploads`，`taskId` 仅 `[A-Za-z0-9_-]{1,64}`，忽略请求体传入的 `mediaDir`。
- **隐私脱敏**：赛事公开数据默认隐藏学号（`loadTournamentBundle` 仅组织者/管理员 `includeStudentIds` 时返回）；邮箱仅本人 `/api/auth/me` 可见；`/api/media` 不可匿名。
- **响应头**（`next.config.ts` 全站）：`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`、`Strict-Transport-Security: max-age=15552000`。**未配置 CSP**（Next 注入内联脚本，严格 CSP 需 nonce 基建）。
- 口令 bcrypt cost 10；AI Token 用 `timingSafeEqual` 常量时间比较；生产缺 `SESSION_SECRET` 时鉴权请求直接报错（fail-fast）。

## 11. 性能与扩展性

**现状瓶颈（单实例假设）**

| 项 | 现状 | 影响 |
|---|---|---|
| 数据库 | SQLite 单文件、单写入方 | 并发写串行；触发器为 SQLite 方言，无法直接换库 |
| 限流 | 进程内 Map | 多实例不共享计数 |
| 实时推送 | EventEmitter 仅同进程 | SSE 跨实例失效，依赖 5s 轮询兜底 |
| 媒体 | 本地磁盘 + Node 流式代理 | 多实例需共享存储/NFS 或对象存储 |
| AI | 全局并发 1、单任务 ≤600s | 高峰期排队；长视频内存峰值高（SimpleDetector 26s/720p 约 0.7GB，TrackNet 可达数 GB） |

**合理容量**：校园单场馆/单赛事场景（数十至数百用户）足够；页面 `force-dynamic` 无缓存，热点页（首页、比分墙）为轮询直查库。

**多实例/规模化迁移建议**：① 数据库换 PostgreSQL（预约重叠改用排他约束或应用层事务锁，迁移触发器逻辑）；② 限流与 SSE 广播换 Redis；③ 媒体迁对象存储并保留鉴权代理（或改为预签名 URL）；④ AI 任务改外部队列 + 独立 worker，web 只做任务状态机；⑤ 热点读接口加短 TTL 缓存。任何迁移都要先处理「AI 回调 → web 单写入」与媒体路径两处耦合。

## 12. 测试体系与质量门禁

| 层 | 内容 | 运行方式 |
|---|---|---|
| 单元测试 | vitest，node 环境，12 个 `*.test.ts` / 119 例：计分引擎与弃权、贝格尔/淘汰/分组/排期/排名、积分榜、成就、H2H、预约纯函数、场馆统计 | `npm test`（无需数据库） |
| 端到端 smoke | 7 套脚本共 145 条断言：赛事全流程、淘汰赛、预约/论坛/AI 全链路、约球/通知/个人主页/导出、三期洞察、候补/周期/团体赛、好友/私聊 | `node scripts/smoke*.mjs`，需真实 Next 服务 + **每套全新 seed 的数据库**；smoke3/smoke5 还需 AI 服务在线 |
| 静态检查 | `tsc --noEmit`（strict）、`npm run lint`（eslint-config-next） | 手动 |
| AI | 无 pytest；仅 `ai/tests/make_test_video.py` 合成测试视频生成器，验证靠 smoke3/smoke5 | 手动 |
| CI | **无 CI 配置**（无 workflow/流水线），质量门禁全靠本地执行 | — |

## 13. 可观测性缺口

- 无结构化日志/请求日志/审计日志；排障依赖 Next 控制台与 ai 服务的 `print`（阶段、回调失败、降级警告）。
- 无指标（QPS/延迟/错误率/队列深度）与链路追踪；AI 侧只有 `/healthz` 暴露 `activeJobs/maxConcurrentJobs/defaultDetector/maxVideoSeconds`。
- 通知采用「读取时扫描」（预约提醒、即将上场），未做后台定时任务，因此不读通知中心就不会生成提醒。
- 失败场景可观测性弱：AI 回调连续失败 3 次仅本地打印后停止；任务状态停留在 PROCESSING 需人工/前端重试 dispatch。
