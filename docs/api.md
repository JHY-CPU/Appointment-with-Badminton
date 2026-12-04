# 羽你有约 · API 参考

> 核对方式：逐文件核对 `web/src/app/api/**/route.ts`（59 个文件、73 个方法）与 `ai/main.py`；`reviews/api-inventory.md` 仅作底稿，差异见 §14「底稿修正项」。路径参数统一写作 `{id}` 风格。
>
> 相关文档：[架构说明](architecture.md) · [README](../README.md) · [AI 服务](../ai/README.md)

## 1. 统一约定

### 1.1 基础信息

| 项 | 约定 |
|---|---|
| Base URL | 以部署的 `WEB_BASE_URL` 为准；本地默认 `http://127.0.0.1:3100`（代码回退值），开发也可用 `http://localhost:3000` |
| 编码 | 请求/响应 UTF-8 |
| 请求类型 | JSON `Content-Type: application/json`；上传为 `multipart/form-data`；无 GET 查询字符串以外的复杂参数 |
| 响应包装 | 除媒体流、Excel 导出、SSE 外，统一 `{ "ok": true, "data": ... }` / `{ "ok": false, "error": "中文错误信息" }`（`web/src/lib/api.ts`） |
| 创建成功 | 多数创建接口返回 `201`，`data` 一般是 `{ id }` 或含少量字段 |
| 时间格式 | 数据库 `DateTime` 一律序列化为 ISO-8601 UTC 字符串（`toISOString()`，带 `Z`）；业务日期用 `YYYY-MM-DD` 字符串（服务器本地时区），小时为 0–24 整数，`weekday` 0=周日 … 6=周六 |
| 分页现状 | **仅通知列表有分页**（`?page=`，每页 30）；私聊消息用 `?before=<ISO 时间>` 游标（每次 100 条，返回 `hasMore`）；其余列表接口无 offset/limit 参数，服务端固定 `take`（见各接口说明） |

### 1.2 HTTP 状态码语义

| 状态码 | 含义 | 典型场景 |
|---|---|---|
| 200 / 201 | 成功 / 创建成功 | 查询、更新 / 建赛、预约、发帖等 |
| 206 | 部分内容 | 媒体 Range 请求成功 |
| 400 | 参数或业务校验失败 | 字段格式/长度/区间非法、状态不允许、赛程已生成后撤销报名、取消已开始的预约 |
| 401 | 未认证 | 未登录；AI 回调 `X-AI-Token` 缺失/错误 |
| 403 | 已认证但无权限 | 非本人/非管理员、非好友私聊、非组织者操作、路径越界 |
| 404 | 资源不存在 | 赛事/任务/帖子/约球/场馆/文件不存在 |
| 409 | 资源冲突 | 场地预约冲突、候补冲突（`BookingError` 包装为 409 的接口） |
| 413 | 请求体过大 | `Content-Length` 超过接口上限（`rejectLargeBody`） |
| 416 | Range 不合法 | 媒体请求的 `Range` 头多段/越界/size=0 |
| 429 | 触发限流 | 登录/注册/发帖/上传等频控（见 §13.2） |
| 500 | 未处理异常 | 未捕获错误由 Next.js 返回，非统一 JSON |

> 注意：业务冲突的状态码不完全一致——`POST /api/venues/{id}/bookings` 与 `POST /api/waitlist` 返回 **409**；而 `DELETE /api/bookings/{id}`、取消候补、周期审批冲突返回 **400**。以源码为准，调用方应同时处理 400/409。

### 1.3 鉴权方式

| 方式 | 适用 | 说明 |
|---|---|---|
| Cookie 会话 | 浏览器与所有用户接口 | Cookie 名 `session`，JWT HS256（claim `uid`/`sv`），`HttpOnly`、`SameSite=Lax`、`Path=/`、7 天；`Secure` 由 `COOKIE_SECURE`/`WEB_BASE_URL`/`NODE_ENV` 决定。写操作凭 Cookie 自动携带，无需额外头 |
| `X-AI-Token` | AI 回调与 AI 内部接口 | 请求头令牌（与 `AI_TOKEN` 环境变量一致），web 侧常量时间比较；用于 `PATCH /api/analysis/{id}` 与 ai 的 `/analyze`、`/calibrate` |
| 匿名 | 公开接口 | 见 §10；4 个「软公开」接口匿名返回空值/零值而非 401 |

会话被吊销（改密 / 退出所有设备使 `sessionVersion +1`）后，旧 Cookie 立即失效，表现为 401。

## 2. 认证与会话（6）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| POST | `/api/auth/register` | 公开 | 注册即登录（Set-Cookie）。body：`email`、`password`（8–72）、`name`（≤20）、`studentId?`（≤32）、`gender?`（MALE/FEMALE/UNKNOWN）。注册一律 `USER`；邮箱/学号查重；IP 限流 20/10min |
| POST | `/api/auth/login` | 公开 | body：`account`（邮箱或学号，自动转小写）+ `password`。三层限流；失败统一 401「账号或密码错误」，成功返回 `{id,name,role,studentId}` + Set-Cookie |
| POST | `/api/auth/logout` | 公开 | 仅清除当前 Cookie，无需登录 |
| POST | `/api/auth/logout-all` | 登录 | `sessionVersion +1` 并清 Cookie → 全端下线（旧 token 全部失效） |
| GET | `/api/auth/me` | 软公开 | 已登录返回 `{user:{id,name,role,email,studentId}}`；未登录返回 **200** `{user:null}`（不返回 401） |
| POST | `/api/auth/password` | 登录 | body：`oldPassword`+`newPassword`（8–72，且异于旧密码）；校验旧密码后改密并 `sv+1`、当前设备重签 Cookie；限流 5/10min |

## 3. 赛事与比赛（17）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/tournaments` | 公开 | 全部赛事列表（含 `organizerName`、`registrationCount`），按创建时间倒序；无分页 |
| POST | `/api/tournaments` | 登录 | 建赛。body：`name`（≤50）、`type`（SINGLES/DOUBLES/MIXED）、`format`（ROUND_ROBIN/KNOCKOUT/GROUP_KNOCKOUT/**TEAM**）、`rulesId?`（BWF_15/BWF_21，默认 BWF_15）、`description?`、`venue?`、`courtCount`（1–16）、`maxPlayers`（4–256）、`groupCount`（2–8）、`advancePerGroup`（1–4）、`startDate?`、`registrationDeadline?`。限流 5/h |
| GET | `/api/tournaments/{id}` | 公开 | 赛事完整聚合：`tournament/registrations/teams/groups/matches/standings/announcements` + `isOrganizer`；匿名与普通用户学号脱敏（仅组织者/管理员返回 studentId） |
| PATCH | `/api/tournaments/{id}` | 组织者/管理员 | body：`action` = `close-registration`（REGISTRATION→GROUPING）/`reopen`（GROUPING→REGISTRATION，已有赛程拒绝）/`start`（SCHEDULED→IN_PROGRESS）/`finish`（IN_PROGRESS→FINISHED，未结束场次存在时需 `force:true`） |
| POST | `/api/tournaments/{id}/register` | 登录 | 报名。body：`partnerStudentId?`。事务内硬校验报名截止/人数上限/重复报名；双打双方互填学号时自动配对建队；返回 `{id,teamId}` |
| DELETE | `/api/tournaments/{id}/register` | 登录 | 撤销报名（仅 REGISTRATION/GROUPING）；置 WITHDRAWN、解绑队伍，空队且未被比赛引用时删除 |
| PATCH | `/api/tournaments/{id}/registrations` | 组织者/管理员 | 报名管理。body：`action` = `approve` / `remove`（仅报名/分组阶段）/ `setSeed`（`seedScore` 0–3000）/ `setSide`（`side`=0/1/null，团体赛分边）；`registrationId` 必填 |
| POST | `/api/tournaments/{id}/registrations` | 组织者/管理员 | 组织者手动配对双打：`regAId`+`regBId` → `{teamId}`；单打赛事拒绝 |
| POST | `/api/tournaments/{id}/generate` | 组织者/管理员 | 生成赛程（循环/淘汰一次生成；小组赛制先只生成分组+小组赛）；返回 `{warnings,matchCount}` |
| POST | `/api/tournaments/{id}/generate-knockout` | 组织者/管理员 | 小组赛全部结束后按各组名次生成淘汰赛；已有淘汰赛/小组未完赛时 400 |
| POST | `/api/tournaments/{id}/lineup` | 组织者/管理员 | 团体赛排阵。body：`teamAName/teamBName/sides/lineup`（MS/WS/MD/WD/XD）+ `force?`；生成 5 场 `stage=TEAM` 比赛，A 队恒为主队；已有比分时需 force |
| GET | `/api/tournaments/{id}/live` | 公开 | 比分墙轮询数据：`inProgress`、`upcoming`（≤12）、`recentFinished`（≤12）、`standings`、`knockout`、`teamMatches` |
| GET | `/api/tournaments/{id}/export` | 登录 + 组织者/管理员 | 下载成绩册 `.xlsx`（`Content-Disposition: attachment`） |
| GET | `/api/tournaments/{id}/announcements` | 公开 | 公告列表（置顶优先、最新在前，≤50） |
| POST | `/api/tournaments/{id}/announcements` | 组织者/管理员 | 发公告：`title`（≤60）、`body`（≤1000）、`pinned?`；同时给有效报名者写站内通知（≤200 人）；限流 10/min |
| DELETE | `/api/tournaments/{id}/announcements/{announcementId}` | 组织者/管理员 | 删除公告（须属于该赛事） |
| PATCH | `/api/matches/{id}` | 组织者/管理员 | 记分操作。body：`op` = `point`（需 `side`=home/away）/`undo`/`reset`/`walkover`（需 `side`）/`court`（需 `courtNo`，0 表示清空）；仅赛事 IN_PROGRESS 可改；`scoreLog` 乐观锁重试 5 次；返回更新后 match DTO |

## 4. 场地、预约与候补（16）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/venues` | 公开 | 场馆列表（含 `todayBookings` 今日预约数） |
| PATCH | `/api/venues/{id}` | 管理员 | 场馆设置（部分更新）：`name`（≤30、查重）、`location`、`courtCount`（1–16）、`openHour`（0–23）、`closeHour`（1–24）、`maxHoursPerBooking`（1–8）、`maxHoursPerUserPerDay`（1–12）。缩场地/缩时段/缩单笔上限时校验未来预约，冲突拒绝并提示先处理 |
| GET | `/api/venues/{id}/board` | 公开 | 预约看板。query：`date=YYYY-MM-DD`（默认今天，仅未来 14 天）；返回 场地×时段网格、预约人姓名（公开透明）、候补计数 |
| POST | `/api/venues/{id}/bookings` | 登录 | 预约。body：`courtNo`、`date`（14 天内）、`startHour`、`hours`（≤单笔上限）、`note?`（≤50）。事务内重叠校验 + 每日上限 + 唯一约束/触发器兜底；冲突返回 **409** |
| DELETE | `/api/bookings/{id}` | 登录（本人/管理员） | 取消预约；已开始/已过去 400；取消后自动处理候补递补，并通知管理员（周期预约时段被取消时） |
| GET | `/api/bookings/mine` | 登录 | 我的预约（≤50 条，含 `upcoming` 标记） |
| GET | `/api/bookings/export` | 管理员 | 下载全部预约记录 `.xlsx` |
| POST | `/api/waitlist` | 登录 | 加入候补。body：`venueId`、`courtNo`、`date`、`startHour`、`endHour`；与预约同强度校验；同时段每人一条、队列上限 10；冲突返回 **409** |
| GET | `/api/waitlist` | 登录 | 我的候补（WAITING，≤50） |
| DELETE | `/api/waitlist/{id}` | 登录 | 取消候补（本人，仅 WAITING） |
| POST | `/api/bookings/recurring` | 登录 | 周期预约申请。body：`venueId`、`courtNo`、`weekday`（0–6）、`startHour`、`endHour`、`weeks`（2–20）、`note?`；日期需落在学期窗口（`RECURRING_MAX_DAYS` 默认 182 天）；返回 `{id,startDate,dates}`，并通知管理员 |
| GET | `/api/bookings/recurring` | 登录 | 我的周期预约申请（≤20） |
| GET | `/api/bookings/recurring/pending` | 管理员 | 待审批申请列表（全部字段 + 用户名/场馆名） |
| POST | `/api/bookings/recurring/{id}/review` | 管理员 | 审批。body：`approve`=true 批准（逐周生成预约，冲突/过期周跳过并记入 `result`，条件更新占位防并发重复生成）或 false 拒绝（PENDING→REJECTED） |
| GET | `/api/venues/{id}/stats` | 管理员 | 场馆利用率。query：`from`/`to`（`YYYY-MM-DD`；非法/缺失/超 180 天自动回退最近 30 天）→ 按日/时段/场地聚合与利用率 |
| GET | `/api/venues/{id}/stats/export` | 管理员 | 利用率 Excel 导出（汇总/按日期/按时段三表），query 同上 |

## 5. 约球（6）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/meetups` | 公开 | 约球列表（≤50，按日期/开始时间正序）；query `scope=all|upcoming` 过滤已结束；含 `joined/full/ended` |
| POST | `/api/meetups` | 登录 | 发起约球。body：`date`（14 天内）、`startHour`、`endHour`、`capacity`（2–8）、`skillLevel?`（不限/新手/进阶/高手）、`venueId?`、`courtNo?`、`note?`；有场馆时按该馆开放时段校验；发起人自动成为首个参与者；限流 5/min |
| GET | `/api/meetups/{id}` | 公开 | 详情：参与者列表、场地占用状态（指定场地的预约信息）、`ended` |
| DELETE | `/api/meetups/{id}` | 登录（发起人/管理员） | 删除约球 |
| POST | `/api/meetups/{id}/join` | 登录 | 一键加入；已结束/已加入/人数已满拒绝；返回 `{joined,capacity,full}`；满员即锁定；限流 10/min |
| POST | `/api/meetups/{id}/leave` | 登录 | 退出约球；发起人需直接删除约球 |

## 6. 论坛（6）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/forum/posts` | 公开 | 帖子列表（≤50，置顶优先、最近活跃排序）；query `category` 限定（约球/装备/赛事/教学/闲聊） |
| POST | `/api/forum/posts` | 登录 | 发帖：`title`（1–80）、`content`（1–5000）、`category?`；限流 5/min |
| GET | `/api/forum/posts/{id}` | 公开 | 帖子详情（含全部回帖，按时间正序） |
| DELETE | `/api/forum/posts/{id}` | 登录（作者/管理员） | 删除帖子（回帖级联删除） |
| POST | `/api/forum/posts/{id}/replies` | 登录 | 回帖：`content`（1–2000）；事务内 `replyCount+1` 并更新 `lastActivityAt`；通知楼主（自己回自己不通知）；限流 10/min |
| DELETE | `/api/forum/replies/{id}` | 登录（作者/管理员） | 删除回帖并 `replyCount-1` |

## 7. 好友与私聊（11）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/friends` | 登录 | 一次拉齐：`friends`（含每人未读数，按未读排序）、`requestsIn`、`requestsOut` |
| POST | `/api/friends` | 登录 | 发送好友申请：`targetUserId`、`message?`（≤100）。对方已向我申请时直接互通过；`pairKey` 唯一约束兜底并发；限流 5/min |
| DELETE | `/api/friends/{userId}` | 登录 | 删除好友 / 撤回申请；query `deleteMessages=true` 时同时删除双方私聊记录 |
| GET | `/api/friends/search` | 软公开 | 搜索用户：query `q`（姓名/学号模糊，≤10 条）；已登录时标注 `relation`（none/friends/pending_in/pending_out），未登录返回 **200** `{results:[]}` |
| POST | `/api/friends/requests/{id}/respond` | 登录（接收方） | 处理申请：`accept`=true 通过（置 ACCEPTED 并通知对方）或 false 拒绝（直接删除关系记录） |
| GET | `/api/chat/{userId}` | 登录 + 好友 | 会话消息；query `before=<ISO 时间>` 加载更早（每次 100，`hasMore`）；读取即把对方发来的消息标记已读；约球卡片消息附 `meetup` 摘要 |
| POST | `/api/chat/{userId}` | 登录 + 好友 | 发文本：`content`（1–1000）；写入后 SSE 实时推送 + 通知；限流 30/min |
| GET | `/api/chat/{userId}/stream` | 登录 + 好友 | SSE（`text/event-stream`）：同进程 EventEmitter 秒达 + 每 5 秒轮询数据库兜底与心跳 |
| POST | `/api/chat/{userId}/image` | 登录 + 好友 | 发图片：multipart `file`（≤5MB，jpg/png/webp/gif），落盘 `MEDIA_DIR/dm`；限流 10/min |
| POST | `/api/chat/{userId}/share` | 登录 + 好友 | 分享约球卡片：`meetupId`，仅可分享自己发起/参与且未结束的约球 |
| GET | `/api/chat/unread-total` | 软公开 | 未读私聊总数（导航红点轮询）；未登录返回 **200** `{total:0}` |

## 8. 通知（4）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/notifications` | 登录 | 通知列表（分页，每页 30）：`?page=1`；返回 `{unread,total,page,totalPages,notifications}`；读取前执行提醒扫描（1 小时内预约、即将上场） |
| GET | `/api/notifications/unread-count` | 软公开 | 未读数（轻量轮询）；未登录返回 **200** `{unread:0}` |
| POST | `/api/notifications/read-all` | 登录 | 全部标记已读；返回 `{updated}`；限流 60/min |
| DELETE | `/api/notifications/{id}` | 登录（本人） | 删除单条通知 |

## 9. AI 分析任务与媒体（7）

| 方法 | 路径 | 鉴权 | 说明/要点 |
|---|---|---|---|
| GET | `/api/analysis` | 登录 | 我的分析任务列表（≤30，按创建时间倒序） |
| POST | `/api/analysis/upload` | 登录 | 上传视频并建任务。multipart：`file`（≤200MB，mp4/mov/m4v/avi）、`tournamentId?`/`matchId?`（绑定后该分析在赛事页公开可见）；落盘后立即尝试调度；返回 `{id,dispatched,dispatchError}`；限流 5/10min |
| GET | `/api/analysis/{id}` | 登录 | 任务详情。可见性：任务所有者 / ADMIN / 已绑定赛事者；`result` 为解析后的 JSON（可能为 null） |
| PATCH | `/api/analysis/{id}` | **X-AI-Token** | AI 回调专用。body：`status`（PROCESSING/DONE/FAILED）、`progress?`（0–100）、`error?`（截断 500）、`result?`（JSON 对象，存为字符串）；请求体上限 10MB |
| POST | `/api/analysis/{id}/dispatch` | 登录（所有者/管理员） | 手动重试调度到 AI 服务（仅 QUEUED 状态有效；任务页加载也会自动触发）；限流 30/min |
| POST | `/api/analysis/{id}/calibrate` | 登录（所有者/管理员） | 提交 4 点场地标定：`points=[[x,y]×4]`（左上/右上/右下/左下，0–10000）；触发 AI 三期洞察并回调结果；限流 10/min |
| GET | `/api/media/{...path}` | 登录 + 归属 | 媒体流（`Content-Type` 按扩展名）。路径形态：`/api/media/dm/{msgId}`（私聊图片）、`/api/media/uploads/{taskId}.{ext}`（原视频）、`/api/media/{taskId}/rally-01.mp4`、`/highlight.mp4`、`/heatmap.png` 等；支持 `Range`（206 / 416）；`Cache-Control: private, max-age=3600` |

> 积分榜没有独立 API：`/leaderboard` 页面由 Server Component 直接调用 `lib/leaderboard.ts`（总榜/单打/双打/团体），个人主页同理。

## 10. 公开接口清单（匿名可访问）

严格公开（不读取会话，不含用户私有数据）：

| 方法 | 路径 | 返回 |
|---|---|---|
| POST | `/api/auth/login` | 登录成功 Set-Cookie |
| POST | `/api/auth/register` | 注册并登录 |
| POST | `/api/auth/logout` | 清除 Cookie（无需登录） |
| GET | `/api/tournaments` | 赛事列表 |
| GET | `/api/tournaments/{id}` | 赛事聚合（学号脱敏） |
| GET | `/api/tournaments/{id}/live` | 比分墙数据 |
| GET | `/api/tournaments/{id}/announcements` | 赛事公告列表 |
| GET | `/api/venues` | 场馆列表 |
| GET | `/api/venues/{id}/board` | 预约看板（预约人姓名公开展示） |
| GET | `/api/meetups` | 约球列表 |
| GET | `/api/meetups/{id}` | 约球详情 |
| GET | `/api/forum/posts` | 帖子列表 |
| GET | `/api/forum/posts/{id}` | 帖子详情 + 回帖 |

「软公开」（匿名请求返回 200 + 空值，避免前端轮询报错；登录后返回真实数据）：

| 方法 | 路径 | 匿名行为 |
|---|---|---|
| GET | `/api/auth/me` | `{user:null}` |
| GET | `/api/friends/search` | `{results:[]}` |
| GET | `/api/notifications/unread-count` | `{unread:0}` |
| GET | `/api/chat/unread-total` | `{total:0}` |

## 11. AI 回调与内部接口

### 11.1 web 侧回调入口

| 方法 | 路径 | 鉴权 | 请求体 |
|---|---|---|---|
| PATCH | `/api/analysis/{id}` | `X-AI-Token` | `{ "status": "PROCESSING|DONE|FAILED", "progress": 0-100, "error": "…（可选）", "result": {…（可选）} }` |

AI 服务按 `{WEB_BASE_URL}/api/analysis/{taskId}` 回调；web 更新 `AnalysisTask.status/progress/result/error` 并返回 `{id,status}`。非法状态 400、任务不存在 404、token 错误 401。

### 11.2 AI 服务（FastAPI，默认 `http://127.0.0.1:8100`）

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/healthz` | 匿名 | `{ok:true,service,version,activeJobs,maxConcurrentJobs,defaultDetector,maxVideoSeconds}`；web 调度前探活（超时 1.5s） |
| POST | `/analyze` | `X-AI-Token` | 启动后台分析线程。body：`{taskId, videoPath, mediaDir?, callbackBase?}`；`taskId` 仅 `[A-Za-z0-9_-]{1,64}`，`videoPath` 必须位于 `MEDIA_DIR/uploads`，`mediaDir` 被服务端忽略；时长超限 400，并发已满 429；成功返回 `{ok:true,taskId,status:"PROCESSING"}` |
| POST | `/calibrate` | `X-AI-Token` | 三期洞察。body：`{taskId, videoPath, points:[[x,y]×4], callbackBase?}`；要求任务已有 `result.json` 与 `trajectory.json`，否则 400；与 `/analyze` 共用全局并发槽位 |

版本/健康信息来自 `ai/main.py`（服务版本 `0.2.0`）；`/docs`、`/redoc` 默认关闭，需 `AI_ENABLE_DOCS=true`。web 侧没有独立健康检查路由，存活探测可用公开页面（`GET /`）或 `GET /api/tournaments`。

## 12. 调用示例

### 12.1 登录并携带 Cookie 请求

```bash
BASE=http://127.0.0.1:3100

# 1) 登录：服务端 Set-Cookie: session=<JWT>（HttpOnly）
curl -i -c cookies.txt -X POST "$BASE/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"account":"user@example.edu","password":"<PASSWORD>"}'

# 2) 带 Cookie 读取当前用户
curl -s -b cookies.txt "$BASE/api/auth/me"

# 3) 预约 1 号场明天 19:00 两小时
curl -s -b cookies.txt -X POST "$BASE/api/venues/<VENUE_ID>/bookings" \
  -H 'Content-Type: application/json' \
  -d '{"courtNo":1,"date":"2026-12-05","startHour":19,"hours":2,"note":"社团训练"}'
# → {"ok":true,"data":{"id":"..."}}（201）；冲突时 409 {"ok":false,"error":"预约失败：…"}
```

### 12.2 上传视频并触发分析

```bash
curl -s -b cookies.txt -X POST "$BASE/api/analysis/upload" \
  -F "file=@match.mp4" -F "tournamentId=<TOURNAMENT_ID>"
# → {"ok":true,"data":{"id":"<TASK_ID>","dispatched":true,"dispatchError":null}}
```

### 12.3 AI 服务 `/analyze`（web 内部同款调用）

```bash
curl -s -X POST "http://127.0.0.1:8100/analyze" \
  -H 'Content-Type: application/json' \
  -H 'X-AI-Token: <AI_TOKEN>' \
  -d '{"taskId":"<TASK_ID>","videoPath":"<MEDIA_DIR>/uploads/<TASK_ID>.mp4","mediaDir":"<MEDIA_DIR>","callbackBase":"http://127.0.0.1:3100"}'
# → {"ok":true,"taskId":"<TASK_ID>","status":"PROCESSING"}
```

### 12.4 AI 进度/结果回调（AI → web）

```bash
curl -s -X PATCH "$BASE/api/analysis/<TASK_ID>" \
  -H 'Content-Type: application/json' -H 'X-AI-Token: <AI_TOKEN>' \
  -d '{"status":"PROCESSING","progress":42}'
# 完成时：{"status":"DONE","progress":100,"result":{ /* detector/rallies/shots/... */ }}
```

## 13. 错误与限流说明

### 13.1 请求体大小上限

| 接口 | 上限 | 实现 |
|---|---|---|
| 一般 JSON 写接口 | 1MB | `rejectLargeBody(req, MAX_JSON_BODY_BYTES)` |
| `POST /api/analysis/upload` | 200MB + 1MB（multipart 余量） | 扩展名白名单 + 空文件校验 |
| `POST /api/chat/{userId}/image` | 5MB + 1MB | 同上 |
| `PATCH /api/analysis/{id}`（AI 回调） | 10MB | 结果含回合列表，单独放宽 |

`rejectLargeBody` **只依据 `Content-Length`**，缺失该头的 chunked 请求放行（由下游解析自行约束）。

### 13.2 限流一览（内存滑动窗口，单实例生效；具体值以代码为准）

| 接口 | key 维度 | 阈值 |
|---|---|---|
| POST `/api/auth/login` | 账号 | 10 次 / 5 分钟 |
| | IP+账号 | 20 次 / 1 分钟 |
| | IP | 60 次 / 1 分钟 |
| POST `/api/auth/register` | IP | 20 次 / 10 分钟 |
| POST `/api/auth/password` | 用户 | 5 次 / 10 分钟 |
| POST `/api/tournaments` | 用户 | 5 次 / 1 小时 |
| POST `/api/analysis/upload` | 用户 | 5 次 / 10 分钟 |
| POST `/api/analysis/{id}/dispatch` | 用户 | 30 次 / 1 分钟 |
| POST `/api/analysis/{id}/calibrate` | 用户 | 10 次 / 1 分钟 |
| POST `/api/forum/posts` | 用户 | 5 次 / 1 分钟 |
| POST `/api/forum/posts/{id}/replies` | 用户 | 10 次 / 1 分钟 |
| POST `/api/friends` | 用户 | 5 次 / 1 分钟 |
| POST `/api/chat/{userId}` | 用户 | 30 次 / 1 分钟 |
| POST `/api/chat/{userId}/image` | 用户 | 10 次 / 1 分钟 |
| POST `/api/meetups` | 用户 | 5 次 / 1 分钟 |
| POST `/api/meetups/{id}/join` | 用户 | 10 次 / 1 分钟 |
| POST `/api/notifications/read-all` | 用户 | 60 次 / 1 分钟 |
| POST `/api/tournaments/{id}/announcements` | 用户 | 10 次 / 1 分钟 |

超限统一 429，`error` 为中文提示（不同接口文案不同）。客户 IP 取 `X-Forwarded-For` 首段，缺失时为 `local`——反向代理部署需正确设置该头。

## 14. 底稿修正项

对照 `reviews/api-inventory.md`（启发式扫描，明确注明需源码核对）与源码，差异如下（本文档按源码编写）：

1. `GET /api/analysis/{id}`：底稿标「AI Token+管理员」，实际为**登录用户**访问（任务所有者 / 管理员 / 任务已绑定赛事者可见）；AI Token 只用于同路径 PATCH。
2. `POST /api/analysis/{id}/calibrate`、`POST /api/analysis/{id}/dispatch`：底稿标「管理员」，实际为**登录 + 任务所有者或管理员**。
3. `DELETE /api/bookings/{id}`：底稿标「管理员」，实际为**登录 + 预约本人或管理员**。
4. `GET /api/media/{...path}`：底稿标「管理员」，实际为**登录 + 文件归属鉴权**（私聊图仅收发双方；分析媒体仅任务所有者/管理员，或绑定赛事者）。
5. `DELETE /api/forum/posts/{id}`、`DELETE /api/forum/replies/{id}`：底稿标「管理员」，实际为**作者或管理员**。
6. `DELETE /api/meetups/{id}`：底稿标「管理员」，实际为**发起人或管理员**。
7. `GET /api/tournaments/{id}`：底稿标「组织者/管理员」，实际为**公开**（匿名可读，学号脱敏；仅 PATCH 需组织者/管理员）。
8. `GET /api/auth/me`、`GET /api/friends/search`、`GET /api/notifications/unread-count`、`GET /api/chat/unread-total`：底稿标「登录」，实际为**软公开**（匿名 200 + 空值/零值）。
9. 路径参数写法：底稿使用 `[id]`，本文档统一为 `{id}`；方法与路径数量经源码核对为 **59 个 route 文件 / 73 个方法**，与底稿一致。
