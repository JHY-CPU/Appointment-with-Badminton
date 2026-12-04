# API 与安全审查报告

- 范围：`web/src/app/api` 全部 **53 个 `route.ts`**（2578 行）+ `src/lib/{auth,access,api,ratelimit,ai,media-serve,db,chat-events}.ts` + `next.config.ts` + `web/.env.example`；判定语义另读 `booking/dto/export/notify/social/matchOps.ts`、`schema.prisma`、`seed.ts`、`ai/main.py`。方式：只读静态审查 + 对运行中的 `127.0.0.1:3100` 做匿名只读 HTTP 探测；未启动服务、未改源码/DB/媒体。
- 分级：**P0 阻断 / P1 严重 / P2 一般 / P3 建议**；未实测结论标「待验证」。

## 结论概览

- 数量：**P0 ×1，P1 ×5，P2 ×12，P3 ×11（共 29 项）**。
- 最严重 5 项：
  1. **P0-1** 种子脚本内置固定管理员口令 `admin123`，且全站无改密接口（按 README 部署即存在已知管理员凭据）。
  2. **P1-1** 匿名可读赛事详情，泄露全部报名者**学号**/搭档学号/水平分（运行时已复现 12 条学号）。
  3. **P1-2** 匿名可下载含学号的成绩册 Excel，并可无限次触发全量 Excel 生成。
  4. **P1-3** 候补接口不校验 `endHour`，公开看板按用户可控区间循环 → OOM/卡死。
  5. **P1-4** `/api/media` 鉴权 taskId 与最终读取路径不一致，编码 `..` 可越权读他人媒体（待运行时验证）。
- 总体：认证覆盖完整；IDOR 逐资源校验；无 raw SQL；上传落盘无穿越。系统性问题集中在**公开页透明化的学号越界泄露**、**输入边界（候补/上传/请求体）**、**并发一致性**、**限流覆盖面**。

## 问题清单
### P0 阻断

**P0-1 种子脚本无条件创建固定口令管理员，且无任何改密入口**
- 位置：`web/prisma/seed.ts:11-23`；`README.md:122`；证据：
  ```ts
  if (!existingAdmin) { await db.user.create({ data: { email: 'admin@demo.cn',
      passwordHash: hashSync('admin123', 10), role: 'ADMIN' } }); }
  if (!demo) return;   // 固定管理员在 --demo 判断之前创建
  ```
- 影响：README「快速开始」要求执行 seed；任何按文档部署的实例都有 `admin@demo.cn / admin123` 公开管理员账号。全仓库无改密 API/页面（grep `passwordHash` 仅 register/login 命中），只能改库止损。
- 修复：初始口令取自环境变量或一次性随机值并强制首登改密；`--demo` 之外禁止创建演示管理员；补改密+会话吊销接口。

### P1 严重

**P1-1 公开赛事详情返回全部报名者学号（匿名可读）**
- 位置：`web/src/app/api/tournaments/[id]/route.ts:10-16`；`web/src/lib/tournament/dto.ts:196,219,224`；证据：
  ```ts
  const bundle = await loadTournamentBundle(id);   // GET 无鉴权
  return ok({ ...bundle, isOrganizer });
  studentId: r.user.studentId, partnerStudentId: r.partnerStudentId,
  ```
- 影响：匿名 GET `/api/tournaments/<id>` 即得全部报名者真实姓名、**学号**、搭档学号、审核状态、seedScore、userId、organizerId（实测 12 条 `"studentId":"2024100xx"`）。学号可被撞库/身份伪造。
- 修复：公开视图移除 `studentId/partnerStudentId/seedScore`；仅组织者/管理员返回完整名单（两套 DTO + 测试）。

**P1-2 公开成绩册导出匿名可下载（含学号），且可无限次触发**
- 位置：`web/src/app/api/tournaments/[id]/export/route.ts:6-14`；`web/src/lib/export.ts:99-101`；证据：
  ```ts
  /** 赛事成绩册导出（公开，与比分墙同等可见性） */   // 无登录/角色校验
  const activeRegs = bundle.registrations.filter((r) => r.status !== 'WITHDRAWN');
  ws3.addRow([i + 1, r.name, r.studentId ?? '', …]);   // 报名名单含学号
  ```
- 影响：匿名下载含姓名+学号+队伍的 xlsx（实测 200；sheet「报名名单」含 `202410001…`）；每次请求全量加载+ExcelJS 生成，无鉴权无限流 → CPU/内存放大。
- 修复：导出要求登录且为组织者/管理员；公开版脱敏（去学号）；限流/短时缓存。

**P1-3 候补接口不校验 `courtNo/startHour/endHour`，公开看板可被超大区间拖死**
- 位置：`web/src/app/api/waitlist/route.ts:13-19`；`web/src/lib/booking.ts:236-240,268,344-350`；证据：
  ```ts
  if (!isFutureSlot(date, startHour)) throw new BookingError('该时段已开始');
  return db.waitlistEntry.create({ data: { venueId, courtNo, date, startHour, endHour, userId } });
  // 公开看板 waitlistCounts：
  for (let h = e.startHour; h < e.endHour; h++) map.set(`${e.courtNo}-${h}`, …)
  ```
- 影响：登录用户（注册开放）传 `endHour=2000000000` 即入库；任何人打开该日期公开看板 → 约 20 亿次 Map 写入，事件循环卡死/OOM。`courtNo` 越界、`endHour<=startHour`、NaN 均可入库（NaN 触发 Prisma 异常→500）；`WaitlistEntry` 无唯一约束兜底（`schema.prisma:282-298`）。
- 修复：复用 `bookCourt` 全量校验；`waitlistCounts` 限幅或改按 entry 聚合；加 `(venueId,courtNo,date,startHour,userId,WAITING)` 唯一约束。

**P1-4 媒体路由「鉴权 taskId」与「实际读取路径」不一致 → 越权读他人媒体（待验证）**
- 位置：`web/src/app/api/media/[...path]/route.ts:29-33,55-72`；证据：
  ```ts
  const rel = parts.join('/');            // Next catch-all 逐段 decodeURIComponent
  const full = path.resolve(base, rel);   // .. 可归一到 MEDIA_DIR 内任意位置
  const taskId = parts[0] === 'uploads' ? … : parts[0];   // 按 parts[0] 鉴权
  return serveMediaFile(full, req);               // 实际读 full
  ```
- 影响：Next 对 catch-all 段 `match.split('/').map(decodeURIComponent)`（`web/node_modules/next/dist/shared/lib/router/utils/route-matcher.js:28-29`），`%2e%2e` 解成 `..`。登录用户用自己 taskId `B` 请求 `/api/media/B/%2e%2e/uploads/<他人taskId>.mp4`：鉴权过的是 B，实际读他人视频/分析产物（IDOR）。
- 修复：读取路径必须位于 `base/<已鉴权 id>` 之下；`parts` 含 `..`/`.`/空/分隔符直接 403；改用一次性签名 URL；补编码变体集成测试。
- 备注：**待运行时验证**（需登录态，本次未注册账号以免写 dev.db）；以上为高置信度静态结论。

**P1-5 上传/表单接口先全量 `formData()` 后校验大小，无请求体上限/配额/限流**
- 位置：`web/src/app/api/analysis/upload/route.ts:12,22,26-32`；`web/src/app/api/chat/[userId]/image/route.ts:18,34-44`；证据：
  ```ts
  form = await req.formData();                 // 整个 multipart 先入内存
  const file = form.get('file');
  if (file.size > MAX_SIZE) return fail(...)   // 200MB/5MB 检查在解析之后
  ```
- 影响：路由处理器无默认 body 上限（1MB 限制仅 Server Actions，见 `node_modules/next/dist/docs/01-app/02-guides/server-actions.md:83`；`next.config.ts:3-14` 无配置）。超大 multipart 可在 size 检查前打满内存；视频 200MB/个、无每用户配额，可并发填盘；上传还在请求内同步等待 AI（1.5s+5s）放大占用。
- 修复：反代 `client_max_body_size`；先看 `Content-Length`；流式 multipart 逐块限额；加用户配额与上传/调度限流。

### P2 一般

**P2-1 登录/注册限流可用 `X-Forwarded-For` 伪造绕过（已实测）**
- 位置：`web/src/app/api/auth/login/route.ts:13,16`；`web/src/lib/ratelimit.ts:19-27`；证据：
  ```ts
  if (!rateLimit(`login:acct:${clientIp(req)}:${account}`, 20, 60000)) …
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'   // 完全信任客户端头
  ```
- 影响：实测同 IP 20 次错误后 429，换 XFF 立即恢复 401 → 可无限爆破；`bcryptjs` 同步 `compareSync/hashSync`（`login:27`、`register:38`）阻塞事件循环，可做 CPU 放大。
- 修复：只信任反代写入的 `x-real-ip`/受信代理名单；账号维度失败锁定/验证码；bcrypt 改异步。

**P2-2 非 production 环境回退到仓库内置 JWT 密钥**
- 位置：`web/src/lib/auth.ts:9-16`；证据：
  ```ts
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('生产环境必须配置 SESSION_SECRET…');
  return new TextEncoder().encode(secret ?? 'dev-secret-do-not-use-in-prod');
  ```
- 影响：`NODE_ENV !== 'production'`（`next dev`、误配 staging、未设 NODE_ENV）时，任何人可用仓库内固定密钥离线签发任意 `uid` 会话（管理员 userId 可从公开接口获得）。本次对 3100 实例伪造 → `/api/auth/me` 返回 `{user:null}`，**当前实例未受影响**。
- 修复：删除回退，启动即校验密钥强度；本地用 `.env.local` 随机生成。

**P2-3 注册：首用户成 ADMIN 的竞态 + 开放注册/弱口令/可枚举**
- 位置：`web/src/app/api/auth/register/route.ts:34-43,23,27-32`；证据：
  ```ts
  const isFirstUser = (await db.user.count()) === 0;
  const user = await db.user.create({ data: { …, role: isFirstUser ? 'ADMIN' : 'USER' } });
  if (exists) return fail(exists.email === email ? '该邮箱已注册' : '该学号已注册');
  ```
- 影响：空库并发注册可能产生多个 ADMIN；未 seed 的空库中第一个注册者（任意邮箱、无邮箱验证、无校园域限制）即管理员。按邮箱/学号分别报错可枚举账号；口令仅 6-72 字符无复杂度。`friends/search`（`friends/search/route.ts:14-21`，无限流）登录后可模糊枚举姓名/学号。
- 修复：管理员只由安装脚本创建、注册固定 USER；`count()` 判定入事务或加 bootstrap 唯一标记；统一注册提示；邮箱验证/校园域白名单；口令≥8 + 弱口令库；搜索限流。

**P2-4 预约/报名并发一致性：唯一约束覆盖不足、超员、冲突未捕获为 500**
- 位置：`web/src/lib/booking.ts:144-179`；`schema.prisma:244`；`tournaments/[id]/register/route.ts:19-30,63-71,87-98`；`tournaments/[id]/registrations/route.ts:36-46`；证据：
  ```ts
  @@unique([venueId, courtNo, date, startHour])   // 唯一键只覆盖 startHour，不覆盖区间
  const activeCount = await db.registration.count({ where: { tournamentId, status: { not: 'WITHDRAWN' } } });
  if (activeCount >= t.maxPlayers) return fail('报名人数已满');
  const reg = await db.registration.create({ … });   // 非原子；P2002 无 try/catch
  ```
- 影响：`7-9` 与 `8-10` 不触发唯一冲突，并发检查-插入可双订（SQLite 写锁/快照下更常表现为 500，标**待验证**）；报名/双打配对并发可超 `maxPlayers`，同用户并发报名 P2002 → 500；赛程生成后仍可撤销/移除，删除 Team 若被 Match 外键引用（`schema.prisma:129-132`）会 FK 500 或留幽灵队伍。
- 修复：Booking 按小时行建模或加区间约束；报名/加入统一事务+条件更新；捕获 P2002/P2003/P2034 映射 409/404；生成赛程后锁定报名。

**P2-5 约球加入容量竞态（可超员）**
- 位置：`web/src/app/api/meetups/[id]/join/route.ts:15-33`；证据：
  ```ts
  const joined = meetup._count.participants;
  if (joined >= meetup.capacity) return fail('人数已满');
  await db.meetupParticipant.create({ data: { meetupId: id, userId: user.id } });
  ```
- 影响：并发请求读到同一 `joined`，均通过校验，participants 可超 capacity（唯一约束只防同用户重复）。
- 修复：事务内 count+create，或条件原子更新 + 超员回滚 409。

**P2-6 私聊 SSE 取消路径不清理 interval/listener**
- 位置：`web/src/app/api/chat/[userId]/stream/route.ts:70-91`；证据：
  ```ts
  const poll = setInterval(() => { void pushNew(); heartbeat(); }, 5000);
  const cleanup = () => { if (closed) return; closed = true; clearInterval(poll); off(); … };
  req.signal.addEventListener('abort', cleanup);
  cancel() { closed = true; }      // 只置位，不清理
  ```
- 影响：消费端调用 `cancel()` 时 interval/监听永不释放，每 5s 继续查库；反复开关会话可累积泄漏。无每用户连接上限。
- 修复：`cancel()` 调用 `cleanup()`，清理不因 `closed` 置位而跳过；限制连接数。

**P2-7 限流覆盖不足且内存限流器无清理**
- 位置：`web/src/lib/ratelimit.ts:3-17`；全仓 `rateLimit(` 仅 6 处（login ×2、register、chat POST、chat image、friends POST）；证据：
  ```ts
  const store = globalForRatelimit.__ratelimit ?? (… = new Map());
  const arr = (store.get(key) ?? []).filter((t) => now - t < windowMs);  // 只在同 key 再命中时清旧值
  store.set(key, arr);                                                   // key 永不删除
  ```
- 影响：上传、分析调度/标定、赛事创建/报名、约球创建/加入、发帖/回帖、预约/候补、导出、通知刷新均无限流；键（含攻击者可控的 `login:acct:ip:account`）只增不删，内存单调增长。
- 修复：路由级统一限流（用户+IP+路由），上传/AI/导出加严；Map 增加过期清理与容量上限；多实例换 Redis。

**P2-8 未捕获异常普遍 → 500；状态码/幂等语义不准确**
- 位置：`tournaments/[id]/register/route.ts:63-71`（P2002）、`lib/booking.ts:202`（并发重复取消 P2025）、`lib/media-serve.ts:20`（`statSync` 抛错）、`bookings/[id]/route.ts:15-17`、`waitlist/[id]/route.ts:15-17`；证据：
  ```ts
  // 53 路由中 10 处 `throw e`，其余 Prisma 错误直接冒泡
  try { … } catch (e) { if (e instanceof BookingError) return fail(e.message, 400); throw e; }
  // 取消预约「不存在/别人的」→400；候补参数错误→409；重复注册→400
  ```
- 影响：唯一约束/外键/记录不存在等竞态错误变 500，客户端无可用提示；401/403/404/409 混用；重复操作不幂等。
- 修复：统一错误包装并映射 Prisma `P2002/P2003/P2025/P2034`；分清 400/401/403/404/409；写操作补幂等键。

**P2-9 错误信息回传内部细节**
- 位置：`tournaments/[id]/export/route.ts:11-14`；`lib/ai.ts:86-88` + `analysis/upload/route.ts:74-76`；证据：
  ```ts
  return fail(e instanceof Error ? e.message : '导出失败', 404);              // 内部异常原文回传
  return { dispatched: false, error: `AI 服务返回 ${res.status} ${text.slice(0, 120)}` };
  ```
- 影响：暴露内部错误/拓扑信息（AI 地址、异常文案），并把 500 伪装成 404。
- 修复：对外固定错误码/文案，细节仅服务端日志；AI 错误按类型映射。

**P2-10 会话不可吊销 + CSRF 依赖 SameSite=Lax + GET 有副作用**
- 位置：`lib/auth.ts:19-37,39-48`；`chat/[userId]/route.ts:25-29`；`notifications/route.ts:14`；无 middleware/proxy（已确认不存在）；证据：
  ```ts
  store.set(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', secure: NODE_ENV==='production', maxAge: 7d });
  export async function clearSessionCookie() { (await cookies()).delete(COOKIE_NAME); }  // JWT 仍有效
  // 全仓无 Origin/Referer 校验、无 CSRF token
  ```
- 影响：登出/被踢后旧 JWT 仍可用 7 天（无 jti/会话版本）；写接口无 Origin 校验，靠 Lax 兜底（同站子域、旧客户端仍可 CSRF）；`GET /api/chat/[id]` 标记已读、通知 GET 写通知（GET 有副作用）。
- 修复：会话表+版本/`jti`，登出与改密吊销；状态变更校验 `Origin`/`Sec-Fetch-Site` 或 CSRF token；副作用端点改 POST。

**P2-11 JSON 接口请求体无上限（23 处 `req.json()`）**
- 位置：示例 `auth/login/route.ts:11`；`grep 'req.json()'` 23 处；`next.config.ts:3-14` 无 body 配置；证据：
  ```ts
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;  // 先整体解析
  ```
- 影响：路由处理器不享受 Server Actions 的 1MB 默认限制，超大 JSON 整体入内存；配合 XFF 绕过可低成本制造内存压力。
- 修复：反代 `client_max_body_size`；代码内 `Content-Length` 预检 + 1MB 上限，超限 413。

**P2-12 分析上传可绑定任意赛事/比赛，无组织者/参与者校验**
- 位置：`analysis/upload/route.ts:34-48`；`media/[...path]/route.ts:66-69`；证据：
  ```ts
  const match = await db.match.findUnique({ where: { id: matchId } });
  linkedTournamentId = match.tournamentId;   // 不校验当前用户与赛事/比赛的关系
  // 绑定后 media 路由对 tournamentId 非空的 task 放开给所有登录用户
  ```
- 影响：任意登录用户可把视频/分析挂到无关比赛公开页（内容注入、误导、清理困难）；私有任务可能意外变公开分享。
- 修复：绑定前校验当前用户为赛事组织者/管理员（或报名者且比赛已结束）；绑定变更记审计。

### P3 建议

- **P3-1 缺少安全响应头**：`web/next.config.ts:3-14` 无 `headers()`；实测 `/api/venues` 仅 `content-type/vary/date/connection`，缺 `X-Content-Type-Options: nosniff`、CSP、`X-Frame-Options/frame-ancestors`、Referrer-Policy、HSTS。建议 `next.config.ts` 或反代统一注入。
- **P3-2 媒体 Range 不完整 + 整文件读内存**：`lib/media-serve.ts:20,29-45,46,57`。`bytes=-500` 被当 `0-500`、多段 Range 416、`end>=size` 416；无论 Range 都 `readFile` 整个文件，大视频并发叠加内存。建议 `createReadStream` 流式、正确处理 suffix/multi-range、限并发。
- **P3-3 上传只校验扩展名不校验 MIME/magic**：`analysis/upload/route.ts:29-31`、`chat/[userId]/image/route.ts:41-44`。任意内容改扩展名即可入库并按对应 Content-Type 回源（未知扩展回退 octet-stream，且无 nosniff）。未发现可执行 XSS 的确切路径（无 `dangerouslySetInnerHTML`、SVG 未放行），仍属内容审核/嗅探面。建议 magic/ffprobe 校验，非媒体加 `Content-Disposition: attachment`。
- **P3-4 AI 回调 token 非常量时间比较、无请求形状校验**：`lib/ai.ts:97-99` 的 `token === AI_TOKEN` 改 `timingSafeEqual`；`analysis/[id]/route.ts:40-53` 回调无 Content-Type/大小限制。
- **P3-5 用户可控备注决定敏感分支**：`lib/booking.ts:176`（note≤50 字、用户可填「周期预约」）、`204-216`（`note.includes('周期预约')` 给全体管理员发通知）。用户取消自己的预约即可广播伪造通知。建议独立 source 字段。
- **P3-6 公开/列表接口无分页上限**：`tournaments/route.ts:10-14`（全量赛事）、`friends/route.ts:15-22`（全量关系）、`notifications/route.ts:14`+`notify.ts:114-164`（每次轮询扫描并可能写通知）。建议分页/limit 与扫描节流。
- **P3-7 内容创建接口无限流/无限量**：`tournaments/route.ts:36-52`、`meetups/route.ts:47-95`、`forum/posts/route.ts:33-49`、`forum/posts/[id]/replies/route.ts:9-19`。任意登录用户可无限创建赛事/约球/帖子，缺反垃圾/审核；建议用户维度限流 + 审核。
- **P3-8 公开预约看板暴露 `userId` 与自由文本 note**：`lib/booking.ts:98-106`、`venues/[id]/board/route.ts:7-13`（匿名）。README 明确姓名透明是设计，但 `userId`/note 无必要公开；建议只返回姓名、去掉 userId。
- **P3-9 无安全审计日志**：`schema.prisma` 无审计模型，改分/审核/移除/导出/删帖/媒体访问无 actor/target/IP 记录，争议或入侵不可追溯；建议审计表或结构化日志。
- **P3-10 AI 回调把一切异常映射 404 且 result 无上限**：`analysis/[id]/route.ts:44-54` 的 `update(...).catch(() => null)` 使校验错误/DB 错误不可区分；`JSON.stringify(body.result)` 未限长（仅受 AI_TOKEN 保护）。建议限长 1MB、校验错误 400。
- **P3-11 SSE 历史回放与已读逻辑次优**：`chat/[userId]/stream/route.ts:21,34-47` 的 `lastSeen=new Date(0)` + `orderBy asc, take 50` 会从最早消息回放（长会话需多轮追上最新），回放时批量标已读；与 `subscribeDm` 并发可能重复推送。建议以最新已读 ID 初始化、desc 取页再反序。

## 已确认正常/亮点（简要）

- **认证覆盖完整**：53 路由逐一核对，除设计公开的 8 个（`auth/login|register|logout`、`venues`、`venues/[id]/board`、`tournaments/[id]/live|export`、`tournaments/[id]` GET）外均有登录校验；`auth/me`、`unread-*` 匿名返回空值属轮询设计。公开比分墙 `/live` 匿名仅返回比赛/排名/赛事元数据，运行时确认不含 `studentId`（`live/route.ts:12-35`）。
- **IDOR 逐资源校验到位**：预约取消（本人/管理员 `booking.ts:196-200`）、通知（本人）、分析（本人/管理员/绑定赛事 `analysis/[id]:24-26`）、私聊（好友双向 `social.ts:5-16`，GET/POST/SSE/图片/分享均校验）、好友删除（只删自己关系）、帖子/回帖（作者/管理员）、约球（发起人/管理员）、报名审核/赛程/记分/场馆设置（组织者或 ADMIN `access.ts:16-25`）。
- **JWT/登录防护**：`jose` HS256 固定算法、验签、`uid` 类型检查；cookie `httpOnly+Lax+path=/+生产 secure+7 天`（`auth.ts:19-48`）；生产缺 `SESSION_SECRET` fail-fast；不存在用户也执行一次 bcrypt 比较并统一文案（`login:25-28`）。实测当前实例拒绝默认 dev 密钥伪造的 token。
- **AI 代理 SSRF 防护到位**：地址仅来自环境变量，校验协议、禁 userinfo/query/hash、主机默认仅本机并支持 `AI_ALLOWED_HOSTS` 白名单，`fetch` 均 `redirect:'error'` 且路径硬编码（`ai.ts:23-45,50,76,114`）；`AI_TOKEN` 为空时回调 fail-closed（`ai.ts:97-99`）。
- **媒体/上传路径防护有效**：`path.resolve + startsWith(base+sep)` 阻止逃出 `MEDIA_DIR`，DM 文件名来自服务端 `msgId+ext` 并校验 `/ \ ..`（`media/[...path]:31-51`）；上传保存名用服务端 cuid（`upload:59-61`、`image:51-53`），用户文件名仅展示且截断 120 字。
- **预约核心校验较好**：`bookCourt` 校验日期/窗口/场地号/整数时段/时长/关门/过去时段，事务内重叠与每日限额检查 + `@@unique` 兜底（`booking.ts:122-192`、`schema.prisma:244`）；候补递补复用同一校验（`booking.ts:310-336`）。
- **好友关系竞态有防护**：`pairKey` 唯一键 + P2002 捕获自动互通（`schema.prisma:331`、`friends/route.ts:104-131`）；回帖计数用事务原子 `increment/decrement`（`posts/[id]/replies:21-30`、`replies/[id]:17-23`）。
- **注入面小**：全仓无 `$queryRaw/$executeRaw`、无 `dangerouslySetInnerHTML`、API 内无 `console.*` 泄密；Excel 导出文件名编码/固定，未发现 CRLF/Header 注入。

## 未覆盖或存疑

1. **P1-4 媒体 IDOR 未运行时验证**：需登录态，为遵守「不改 dev.db」未注册账号。复现：注册 A、B；A 上传得 `taskA`；B 上传得 `taskB`；B 请求 `/api/media/<taskB>/%2e%2e/uploads/<taskA>.mp4`（或 `%2e%2e%2f` 变体），200 即确认。
2. **SQLite/Prisma 并发行为未压测**：交互式事务并发写的 `SQLITE_BUSY`/快照冲突是否造成 500 或丢更新需并发脚本实测。
3. **SSE `cancel()` 是否被框架实际调用**（vs 仅 abort）依赖 Next/undici 行为未实测，但清理缺陷确定存在；**formData 内存峰值**未实测，「路由处理器无内建上限」来自官方文档与 `next.config.ts` 无配置，建议大包验证。
4. **`X-Forwarded-For` 信任假设**取决于部署拓扑（反代是否覆盖），当前实例实测接受伪造；**ai/ 服务本体**（鉴权、回调 URL、文件路径）仅抽查，本报告只覆盖 web 侧代理与回调端。
5. **页面/Server Component** 是否绕过 API 直连 `db` 读取敏感字段不在本次范围，反代/WAF 配置亦未审计；**Next.js 16.4.6 / Prisma 6 依赖漏洞**未做 CVE 检索。

## 实测记录（命令与结果）
| # | 操作 | 结果 |
|---|---|---|
| 1 | 环境 | 3100（web）、8100（ai）在监听，3000 未启动 |
| 2 | 匿名 `GET /api/tournaments` + `/live` | 列表 200；`/live` 200（15026 bytes）且 `studentId` 出现 0 次（正常） |
| 3 | 匿名 `GET /api/tournaments/cmx1shul8...` | **200，18683 bytes；12 个 `"studentId":"2024100xx"` + partnerStudentId/seedScore/userId/organizerId** |
| 4 | 匿名 `GET /api/tournaments/<id>/export` | **200，10015 bytes xlsx；openpyxl 读取 sheet「报名名单」含 `202410001…`** |
| 5 | 匿名访问 `/api/bookings/export`、`/mine`、`/api/analysis`、`/api/media/uploads/x.mp4`、`POST /api/tournaments` | 均 401；`/api/tournaments/<id>/registrations` → 405（无 GET，正常） |
| 6 | 同 `X-Forwarded-For: 10.9.9.1` 连续 22 次错误登录 | 20×401 → **429**；换 `XFF: 10.9.9.2` → **401（绕过）**；回 10.9.9.1 → 429 |
| 7 | 用 `.env.example` 默认 `dev-secret-do-not-use-in-prod` 伪造 `uid=<organizerId>` 的 HS256 JWT 请求 `/api/auth/me` | 200 `{user:null}` → 当前实例已配置强密钥（回退风险仅非 production 部署） |
| 8 | `curl -D - /api/venues` | 响应头无 `X-Content-Type-Options/CSP/X-Frame-Options/Referrer-Policy` |
| 9 | 静态统计 | 53 个 route.ts 全部阅读（2578 行）；`$queryRaw/$executeRaw` 0；`dangerouslySetInnerHTML` 0；API 内 `console.*` 0；`rateLimit(` 6；`req.json()` 23；`throw e` 10；无 `use server`/无 middleware/proxy |

> 声明：本次审查未启动服务、未修改任何源码、`web/prisma/dev.db`、`web/media`、`.env`；唯一写入为 `docs/reviews/01-api-security.md`。
