# 前端审查报告

> 审查对象：`web/`（Next.js 16.4.6 App Router + Turbopack、React 19.3、TypeScript strict、Tailwind CSS 4、Prisma 6）。
> 范围：`src/app` 下 27 个 `page.tsx`、`layout.tsx`、`globals.css`、`favicon.ico`、26 个含 `'use client'` 的组件、`src/components/*`（7 个）。只读审查，未修改源码。
> 方法：逐文件阅读 + 对照 `web/node_modules/next/dist/docs/`（`01-app/01-getting-started/03-layouts-and-pages.md`、`15-route-handlers.md`、`16-proxy.md`、`10-error-handling.md`、`03-api-reference/03-file-conventions/page.md`、`loading.md`、`04-functions/generate-viewport.md` 等）核对 Next 16 约定；`tsc --noEmit`、`eslint src`、读取 root 的生产构建日志；对运行中的 `http://localhost:3100` 做只读 GET 验证。
> 说明：本机 Chrome 存在但 headless 启动被沙箱拒绝（crashpad `OpenProcess` 拒绝访问），390px 视觉类结论为 CSS 静态推断，标「待验证」。

## 结论概览

- **P0：1 条；P1：6 条；P2：13 条；P3：14 条（共 34 条）**。类型检查 0 错、ESLint 0 error / 11 warning、生产构建通过（全部路由为动态 ƒ，符合 `cacheComponents: false`）。
- 最严重 5 项：
  1. **P0 候补队列入口失效**：预约看板已预约格子没有绑定点击事件，README 主推的「满员一键排队」从 UI 完全不可用（`booking-board.tsx:305-323`）。
  2. **P1 通知死链**：场地预约成功通知 `link: '/bookings'`，仓库无该页面，点击必进 404（`lib/notify.ts:53`，实测 404）。
  3. **P1 强制完赛不可用**：`forceFinish` 永远为 false，未完赛场次的赛事无法从组织者后台收尾（`manage-client.tsx:15/45/175`）。
  4. **P1 移动端顶栏溢出**：7 个导航项 + 登录/注册无任何响应式处理，390px 必然横向溢出（`layout.tsx:24-63`）。
  5. **P1 无加载/错误/404 兜底**：无 `loading.tsx`/`error.tsx`/`not-found.tsx`/`global-error.tsx`，实测 404 显示 Next 默认英文页，导航与异常无反馈。

## 问题清单

### P0（1）

- **P0-1 已预约格子点击无反应，候补队列功能从 UI 完全不可用** — `web/src/app/venues/[id]/booking-board.tsx:305-323`（booked 分支只渲染无 `onClick` 的 `<div className="…cursor-pointer…">`）；`clickCell` 的 booked 分支（`:143-173`）永远不会被调用，全文件 `onClick` 只在 `:345`（空格）绑定。
  - 证据：`:311-313` `<div className={`${base} cursor-pointer bg-volt/15 text-volt hover:bg-volt/30`} title={…}>`；`:345` 仅 `return (…<button … onClick={() => clickCell(c, h)}>+</button>)`。
  - 影响：满员时段无法排队；`/api/waitlist` 与「我的候补」仅剩「取消」可用，`Empty` 文案「点击已被预约的格子即可排队」（`:444`）成为误导。用户可见功能缺失，且与 README「候补队列：满员时段一键排队」不符。
  - 修复：booked 分支改为 `<button onClick={() => clickCell(c,h)}>` 或给 div 绑 `onClick`，补 `aria-label`（场地/时间/候补）；同时补一条点击后 toast/提示。

### P1（6）

- **P1-1 预约成功通知链接 `/bookings` 是死链（404）** — `web/src/lib/notify.ts:53`（`notifyBookingSuccess` 的 `link: '/bookings'`）；路由表中无 `/bookings`。
  - 证据：`type: 'BOOKING_SUCCESS', … link: '/bookings'`。实测 `GET http://localhost:3100/bookings` → **404**（默认英文 404 页）。
  - 影响：每次预约成功（含候补递补、周期预约生成）点通知都到 404；用户无法从通知回到自己的预约。
  - 修复：改为 `/venues`（可带 `#my-bookings`）或新增 `/bookings` 页；对其他 `notify` link 做一次路由存在性检查（`/tournaments/:id`、`/forum/:id`、`/meetups/:id`、`/venues` 均存在）。
- **P1-2 组织者后台无法强制完赛（提示与按钮文案误导）** — `web/src/app/tournaments/[id]/manage/manage-client.tsx:15` 定义 `forceFinish`，`:45` 只在动作后 `setForceFinish(false)`，全文件从未 `setForceFinish(true)`；`:169-177` 的「确认强制完赛请再点击一次上面的按钮」永远不会进入 force 模式。
  - 证据：`:50` `if (forceFinish) return statusAction('finish', { force: true });`（forceFinish 恒 false）；`:175` `{msg.includes('还有') && … && !forceFinish && <p>…再点击一次…</p>}`。
  - 影响：存在未结束场次时「完赛」始终提示确认，但再点仍是普通 finish，赛事无法结束（只有直接调 API 才能强制完赛）。
  - 修复：finish 失败且 `msg` 命中未完赛提示时 `setForceFinish(true)`；或改为二次确认对话框显式传 `force: true`。
- **P1-3 移动端 390px 顶栏导航横向溢出** — `web/src/app/layout.tsx:24-63`：`<nav className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4">`（`:25`）+ 7 个链接的 `flex items-center gap-3`（`:37-61`）+ 右侧「创建赛事/铃铛/用户名/退出」或「登录/注册」（`:63-101`），无 `flex-wrap`、无 `hidden md:flex`、无折叠菜单。
  - 证据：`:25` `flex h-16 … items-center gap-8 px-4`；`:37` `<div className="flex items-center gap-3 text-sm … lg:gap-4">`（lg 以下仅缩小间距，仍一行）。
  - 影响：390px 下 logo+7 链接约 600-700px 宽，整页出现横向滚动条，右侧登录/注册被挤出视口（移动端首屏不可用）。属「待验证」视觉细节，但溢出为确定性结论。
  - 修复：`hidden lg:flex` 桌面导航 + 移动端汉堡菜单；或导航横向可滚动并给 `overflow-x-auto`，并给 `nav` 加 `min-w-0`/`shrink` 防溢出。
- **P1-4 缺少 loading / error / not-found / global-error 约定文件** — `web/src/app/` 下不存在这四个文件（`ls` 实测均 No such file）；构建路由表仅有 `/_not-found`。
  - 证据：实测 `GET /bookings`、`/users/nonexistent`、`/tournaments/nonexistent` 均返回 Next 默认页，可见文本 `404: This page could not be found.`（英文、黑底白字样式，与全站深色中文 UI 割裂，且无返回首页引导）。
  - 影响：① 任何 `notFound()` 都是英文 404；② 21 个 `force-dynamic` 页面每次导航都等服务端数据、无加载反馈（弱网像卡死）；③ 任一 Server Component 抛错（如 `analysis/[id]` 的 `JSON.parse`）落回框架默认错误页，无重试入口。
  - 修复：新增 `app/not-found.tsx`（中文+返回链接）、`app/error.tsx`（client，含 reset 按钮）、`app/global-error.tsx`、关键段（tournaments/users/analysis）加 `loading.tsx` 骨架。
- **P1-5 未登录可进入 5 个写操作页/好友页，无登录引导，提交后才 401** — `meetups/new/page.tsx:7-12`（Server Component 直接渲染表单）、`tournaments/new/page.tsx:9`、`forum/new/page.tsx:9`、`analysis/new/page.tsx:24` 均为无鉴权的 client 页面；`friends/page.tsx:36` 是 client 页面，`refresh()` 401 后静默吞掉（`:55-57`），首屏显示「我的好友（0）还没有好友——在下方搜索球友并添加！」（`:172-173`）。
  - 证据：实测未登录 `GET /meetups/new`、`/tournaments/new`、`/forum/new`、`/analysis/new` 均 200 且渲染完整表单；`/friends` 的 SSR HTML 直接输出「我的好友（0）…还没有好友」；对应接口 `GET /api/friends`、`/api/bookings/mine` 实测 401。
  - 影响：用户可能填完整张表（含报名/发布）后才看到「请先登录」；好友页把「未登录」渲染成「零好友」，误解为数据丢失。
  - 修复：Server 页面 `getCurrentUser()` 为空时 `redirect('/login?next=…')`；client 页面加登录态守卫（或改为 Server 壳 + 登录提示）；`api()` 对 401 统一处理跳登录。
- **P1-6 通知删除按钮嵌在 `<Link>` 内：点 ✕ 会同时触发跳转，且是非法嵌套交互** — `web/src/app/notifications/page.tsx:92-104`（`inner` 中包含 `<NotificationDelete/>`，随后 `n.link ? <Link href={n.link}>{inner}</Link> : …`）；`notification-actions.tsx:51-69` 的删除 `onClick` 未 `preventDefault/stopPropagation`。
  - 证据：`:94` `<NotificationDelete id={n.id} />` 位于 `:98-100` `<Link key={n.id} href={n.link}>{inner}</Link>` 内部；`<a><button>` 为 HTML 非法结构。
  - 影响：通知中心里点「✕ 删除」会先/同时导航到通知详情，删除操作与跳转叠加；读屏/键盘下焦点语义错乱。
  - 修复：把删除按钮移出 Link（整行 grid，右侧操作区独立），或在 Link 外套相对定位容器；最好整行点击跳转 + 操作区 `stopPropagation`。

### P2（13）

- **P2-1 赛事「报名名单」对未登录用户公开显示学号，与个人页「学号仅本人/管理员可见」矛盾** — `web/src/app/tournaments/[id]/page.tsx:256-283`（表头含「学号」，`:272` `{r.studentId || '—'}`），页面本身不鉴权；对照 `users/[id]/page.tsx:17-18` 注释「S3：学号仅本人和管理员可见」。
  - 实测未登录 `GET /tournaments/cmx1shul8000d62yg3p9uxhcx?tab=registrations` 返回 `01 陈一鸣 202410001 …` 等 12 条学号。
  - 影响：学号（校园身份标识）对任何访客可见，隐私口径前后不一致。修复：列表对非本人/非管理员做脱敏（如 `2024***001`），或管理员/组织者才展示完整学号。
- **P2-2 约球详情「去预约场地」深链参数被看板忽略，一键跳转不落位** — `web/src/app/meetups/[id]/page.tsx:131-136` 生成 `?date=…&court=…&hour=…`；`venues/[id]/page.tsx:8-27` 未接 `searchParams`，`booking-board.tsx:59` 固定 `useState(today)`。
  - 证据：实测 `GET /venues/cmx0m6c85001262ngq4w56pks?date=2026-12-05&court=2&hour=9` 的 SSR 仍选中「今天」，页面无任何「已选」格。
  - 影响：README 宣称的「未预约时一键跳转预约看板」实际只是打开今天看板，用户需手动重选日期/场地/时段，易错订。修复：看板接收 `searchParams` 并初始化 `date/court/sel`，滚动定位；非法参数回退今天。
- **P2-3 积分榜「团体榜」前三领奖台链接 `/users/undefined`（404）** — `web/src/app/leaderboard/page.tsx:26-29`：`row.linkUserIds.length > 1 ? row.name : <Link href={`/users/${row.linkUserIds[0]}`}>`；团体榜行由 `lib/leaderboard.ts:288-290` 以 `bump(entries, winnerName, winnerName, [])` 生成，`linkUserIds` 为空数组，length=0 走 Link 分支。
  - 影响：团体榜前 3 名点队名 → `/users/undefined` 404；与 README「选手可跳转个人主页」不符。修复：`linkUserIds.length !== 1` 时渲染纯文本；或给团队行提供队伍页。
- **P2-4 聊天「加载更早消息」会被 30s 兜底刷新/发送消息重置为最近 100 条** — `web/src/app/chat/[userId]/chat-window.tsx:85-95`（`refresh()` 直接 `setMessages(d.messages)` 覆盖）+ `:116-118`（30s 全量 refresh）+ `:129-144`（`loadEarlier` 合并旧消息）。
  - 影响：用户翻看历史后，一旦发消息或等 30s，已加载的更早消息被清空、`hasMore` 复位，滚动位置也被 `:125-127` 拉回底部。修复：refresh 只更新尾部/合并（保留已加载前段），或记录 `oldestLoaded` 按区间增量拉取。
- **P2-5 预约看板切日期无请求竞态保护；加载/失败无 UI（SSR 空表）** — `booking-board.tsx:91-98`（`loadBoard` 直接 `setBoard(d)`，不校验当前 `date`）、`:113-118`（effect 只 clearTimeout，无 AbortController/序号）；`:60` 初值 null，`:287-300` `board?.hours`/`board?.courts` 为空即渲染空表，`:95-97` 失败时 `setBoard(null)` 无错误提示。
  - 证据：实测 SSR HTML 中无 `07:00` 也无任何场地行（只有「场地」表头与图例）；失败时用户看到永久空网格。
  - 影响：快速切日期时旧响应可能覆盖新日期，导致「已被约」显示成空位（确认时被服务端冲突拒绝）；弱网/接口失败时看板空白无反馈。修复：在 `loadBoard` 中记录请求 date/序号（或 AbortController），仅当 `date === 当前` 时 set；加 loading 骨架与失败重试。
- **P2-6 周期预约提交成功提示写入已关闭的 Modal，用户无成功反馈** — `booking-board.tsx:187-202`：`await api(...)` 后先 `setRecOpen(false)`（`:195`），再 `setRecMsg('✓ 周期预约申请已提交…')`（`:196`），而 `recMsg` 的渲染位置在 Modal 内（`:549`），`Modal open=false` 时返回 null（`components/ui.tsx:109`）。
  - 影响：提交成功后弹窗直接关闭，看不到任何确认，只能从「审批队列」猜测是否成功。修复：成功提示移到页面级（与 `msg`/`waitHint` 同层）或在关闭前短暂展示。
- **P2-7 时间/日期显示依赖服务器时区；datetime-local 按服务器本地时区解析** — `lib/labels.ts:60-65` `formatDateTime` 用 `toLocaleString('zh-CN')`（无 `timeZone`）；服务端组件同类调用：`notifications/page.tsx:84`、`forum/page.tsx:97`、`forum/[id]/page.tsx:45/64`、`users/[id]/page.tsx:71`、`analysis/page.tsx:87`、`analysis-section.tsx:42`、`report/page.tsx:38`；`api/tournaments/route.ts:51-53` `new Date(String(body.startDate))` 解析无时区的 `datetime-local` 字符串（Node 按服务器本地时区）；`lib/booking.ts:22` 的 `todayStr()` 同样取服务器本地日期。
  - 影响：部署机非 Asia/Shanghai（容器常用 UTC）时，全站时间整体偏移 8h，赛程/报名截止/预约「今天」错位。修复：统一 `timeZone: 'Asia/Shanghai'`（或从配置读）并在创建时把 datetime-local 显式转换成 ISO 带时区；`todayStr()` 用固定时区计算。
- **P2-8 Modal 无对话框语义、无焦点陷阱、无 Escape 关闭、焦点不归还** — `components/ui.tsx:98-126`：`open` 时渲染 `<div className="fixed inset-0 …" onClick={onClose}>`，内部仅 `onClick` 阻止冒泡，无 `role="dialog"`/`aria-modal`/`aria-labelledby`、无 `onKeyDown`/首焦点管理。
  - 影响：键盘用户打开「周期预约/赛果海报/约球分享」弹窗后 Tab 会跑到背景；Esc 无法关闭；读屏不知道这是对话框。修复：补 `role="dialog" aria-modal="true" aria-labelledby`、Esc 关闭、焦点陷阱与关闭后 focus 归还。
- **P2-9 大面积文字对比度不足（深色底上 slate-500/600 小字号）** — 全仓 `text-slate-500` 126 处、`text-slate-600` 37 处，多为 10-12px（`text-[10px]` 98 处）；例：`layout.tsx:105` 页脚、`booking-board.tsx:413`（预约日期时间）、`score-desk.tsx:253`（每 5s 同步说明）、`notification-actions.tsx:53`。
  - 证据：`#64748b`(slate-500) 对 `#0a0e13`(ink) ≈ **4.39:1**（小字未达 AA 4.5），`#475569`(slate-600) ≈ **2.56:1**（明显不达标）。
  - 影响：深色主题下辅助信息几乎不可读，弱光/低端屏尤甚。修复：时间/说明文案统一用 `text-slate-400`（≈7:1）并避免 10px 以下；如需保留 slate-600 只用于极次要装饰。
- **P2-10 预约看板键盘可用性差 + 已选格无法点击取消（死分支）** — `booking-board.tsx:332-339` `selected` 分支的 `<button>已选</button>` 无 `onClick`（`clickCell` 中 `state === 'selected'` 的取消选择分支 `:163-166` 不可达）；空格子按钮文案只有 `+`（`:343-348`），无 `aria-label`；整表最多 8 场×15 小时=120 个 focusable 按钮。
  - 影响：误选后只能点别的空格重选，不能点「已选」取消；读屏用户听到 120 个「+」。修复：已选格绑定取消；给每个格子 `aria-label={`${courtNo} 号场 ${h}:00 已预约/可选/已选`}`，或用 `role="gridcell"` + 键盘方向键。
- **P2-11 分析上传用 XHR 但卸载无清理，离开页面后上传完成仍会把用户拉回分析页** — `web/src/app/analysis/new/page.tsx:74-106`：`xhr` 在组件外创建，`onload` 中 `router.push(`/analysis/${id}`)`，未保存引用、无 `xhr.abort()`、无卸载标记。
  - 影响：用户上传后切走（如回首页），上传完成瞬间被强制跳转到分析详情；上传中大文件也无法从 UI 取消。修复：保存 xhr 到 ref，`useEffect` 卸载时 abort，`onload` 判断未卸载再导航；提供取消按钮。
- **P2-12 README 主推的「学期报告」页 `/report` 无任何入口** — `web/src/app/report/page.tsx:9` 页面存在且鉴权正常，但全仓 grep `/report` 只有该页自身 import，layout 导航、个人主页、分析页均无链接。
  - 影响：用户只能手输 URL 才能看到学期报告/海报；功能不可发现。修复：在导航用户菜单或个人主页加「学期报告」入口。
- **P2-13 记分台「判 A 胜/判 B 胜」一键终结比赛，无二次确认、无误操作保护** — `score-desk.tsx:242-247`：`onClick={() => op('walkover', { side: 'home' })}`，比赛立即 FINISHED 并自动晋级（`:189-196` 提示「胜者已自动进入下一轮」）。
  - 影响：手机记分台误触即改赛果、影响淘汰赛签位，且没有 undo（悔分只对 point 生效）。修复：`confirm('判 X 胜？该操作不可撤销')`，或提供完赛前撤回。

### P3（14）

- **P3-1 所有页面共用同一 `<title>`，无按页 metadata/OG** — 仅 `layout.tsx:9-13` 导出 metadata；抽查 14 个页面（含赛事详情、个人主页）标题均为「羽你有约 — 校园羽毛球赛事平台」。影响：浏览器多标签无法区分、分享无摘要。建议关键动态页加 `generateMetadata`（赛事名/选手名）与 `openGraph`。
- **P3-2 服务端直接 `JSON.parse` 未加保护** — `analysis/[id]/page.tsx:30` `result: task.result ? JSON.parse(task.result) : null`（同数据在 API 里有 `parseResult` try/catch）。坏数据 → 500 且无 error 边界（见 P1-4）。修复：抽公共 `parseResult`，失败置 null 并展示「结果损坏」。
- **P3-3 约球列表空态重复渲染两段** — `meetups/page.tsx:66-68`（进行中 Empty「暂无约球——发一个…」）与 `:87-91`（`rows.length === 0` 再渲染 Card Empty「还没有任何约球」）。影响：零数据时同屏两个空态。修复：保留其一或据登录态区分 CTA。
- **P3-4 个人主页「我的预约」未按「即将到来」过滤且按日期倒序** — `users/[id]/page.tsx:47-55` 查询注释写「即将到来」但 `where: { userId }` 无时间条件、`orderBy: [{date:'desc'},{startHour:'desc'}]`；`:196-206` 标题为「我的预约」。影响：显示已过期预约，最新在前，与 README「本人可见：即将到来的场地预约」不符。修复：过滤 `date >= todayStr()` 且按升序。
- **P3-5 首页「我要报名」固定跳 `/login`；已登录访问登录页也不重定向** — `page.tsx:72-77` CTA `href="/login"`（已登录用户也被带到登录页）；`login/page.tsx:9`、`register/page.tsx:9` 无已登录跳转。影响：已登录用户 CTA 失效/困惑。修复：按 `user` 分流（赛事列表/个人报名）；login/register 可拆成 Server 壳页（先 `getCurrentUser` 有则 redirect）+ 客户端表单。
- **P3-6 约球表单结束时间存在非法中间态** — `meetup-form.tsx:81-99`：开始时间可选 7-21，结束时间只渲染 `h > startHour` 的选项；当 startHour=21 时结束下拉无选项但 state 仍为 21，提交后服务端才报错。影响：表单前端校验不完整。修复：开始时间上限 20 或选择开始后自动修正 endHour；提交前校验 `endHour > startHour`。
- **P3-7 轮询不感知页面可见性，隐藏标签页持续请求** — `live-board.tsx:95-102`(5s)、`analysis-view.tsx:98-102`(3s)、`chat-window.tsx:116-118`(30s 全量)、`notification-bell.tsx:20-34`(30s)、`friends-nav-badge.tsx:10-27`(30s)；且铃铛+好友红点同时轮询 = 每 30s 2 请求。影响：后台标签页/长时间停留浪费电量与服务器连接。修复：`document.visibilityState === 'hidden'` 时暂停 setInterval，`visibilitychange` 恢复并立即刷新。
- **P3-8 浏览器 API 使用瑕疵（当前未导致崩溃）** — `chat-window.tsx:166-170` 手工 `headers: { Cookie: document.cookie }`（浏览器会忽略 Cookie 头，且 httpOnly 会话 cookie 读不到，属无效且误导代码）；`live-board.tsx:104-108` 在 render 中读 `window.location.href`（目前靠 `if (!data) return` 短路侥幸规避 SSR，一旦改成传初值即 SSR 崩溃）。修复：删 Cookie 头；`window` 读取放到 `useEffect` 或 `useState` 惰性初始化并在渲染中回退空值。
- **P3-9 文案/弹窗细节** — 错别字：`meetup-actions.tsx:42`「所有参与者都会收到影响」（应为「受到影响」）；原生 `alert` 与内联错误混用：`forum-client.tsx:72/98`、`notification-actions.tsx:62`；`register-button.tsx:64/82` 用未纳入主题的 `text-gray-500`（深色底对比度约 3.6:1）。修复：统一 toast/内联错误与语义色。
- **P3-10 列表无分页/上限、赛事详情每次切 tab 全量服务端重载** — `page.tsx:24-30` 首页 `findMany` 无 take；`tournaments/[id]/page.tsx:168-183` 五个 tab 均为 `?tab=` 的整页 Server 渲染（每次重跑 `loadTournamentBundle` + `analysisTask.count`），无 loading/骨架。影响：数据增长后首页/切 tab 变慢；单循环 N 人 = N(N-1)/2 场，建赛上限 256 人时约 3.2 万场，赛程 tab 会一次性服务端渲染全部 `MatchRow`（无虚拟化/分页），存在明显卡顿风险。修复：首页分页/限量；tab 内容可客户端切换或至少加 Suspense/loading。
- **P3-11 390px 潜在拥挤与溢出（待验证）** — 聊天输入区一行 3 个按钮+输入框+发送（`chat-window.tsx:310-341`）在 390px 下余量很小；消息气泡文本无 `break-words`（`:273-279`），长 URL 可能撑破 `max-w-[75%]`；「我的预约」行多项 flex 不换行（`booking-board.tsx:408-433`）。本机无法跑无头浏览器，需真机复核。
- **P3-12 图片未用 `next/image`，但直接替换会有鉴权问题（需权衡）** — 5 处 `<img>`：`chat-window.tsx:267`、`analysis-view.tsx:261/295/319/359`；ESLint 5 条 `no-img-element` warning。由于 `/api/media/*` 需要登录 cookie，`next/image` 优化器服务端抓取会 401，当前 `<img>` 是合理折中。建议补 `width/height` 或 `aspect-ratio` 防 CLS（首帧图未定尺寸），必要时配自定义 loader/`unoptimized`。
- **P3-13 通知自动已读 + 铃铛刷新滞后** — `notification-actions.tsx:13-25` 打开通知页 1.5s 后自动 `read-all`（会把未翻到第 2 页的通知也标记已读）；`notification-bell.tsx:20-34` 仅在 30s 定时/窗口聚焦时更新，读完后红点最多残留 30s。修复：只标记当前页/进入视口项；mark-all 后派发事件或短轮询一次。
- **P3-14 代码卫生与全局 a11y polish** — 未使用导入/死代码：ESLint 11 warning（`Card`/`Empty`/`ok`/`rateLimit`/`CONTENT_TYPES` 未使用、5 处 img），`clickCell` 的 booked/selected 分支为死代码（见 P0-1/P2-10），`manage-client` 的 `forceFinish` false 死状态（P1-2）；`components/ui.tsx:35` `<button>` 未默认 `type="button"`（当前无表单内误用，属潜在隐患）；全局无 skip link、导航无 `aria-label`/`aria-current`（`layout.tsx:24-25`、`:38-61`），`live-pulse`/`pop-in` 无限/弹入动画无 `prefers-reduced-motion` 降级（`globals.css:56-85`）。修复：按 ESLint 清理；补 skip link、`aria-current`、`@media (prefers-reduced-motion: reduce)`。

## 已确认正常/亮点

- **Next.js 16 约定正确**：所有动态路由的 `params`/`searchParams` 均为 `Promise` 并 `await`（`venues/[id]:8-9`、`tournaments/[id]:35-43`、`notifications:26-43`、`leaderboard:111-116`、`forum:9-14` 等，全部出现处均已 await）；`cookies()` 均 await（`lib/auth.ts`）；项目未使用 middleware/proxy（Next 16 已将 Middleware 更名为 Proxy，旧名文件不存在），鉴权分散在各 page/Route Handler；Route Handler 使用 Web `Request`/`Response`（导出流用原生 `Response`，其余 `NextResponse.json`），符合 16 文档；`cacheComponents: false` 下页面统一 `dynamic = 'force-dynamic'`，构建结果全部为动态 ƒ，语义一致。
- **Server/Client 边界克制、无明显过度 `'use client'`**：`components/ui.tsx`、`match-row`、`standings-table`、`meetup-card`、`analysis-section` 均为 Server Component；`'use client'` 只落在 26 个真正需要交互/浏览器 API 的叶组件；`lib/client.ts` 的 `'use client'` 只被客户端引用。未发现 Server Component 直接使用 `window/document`（`live-board` 有短路保护）。
- **XSS 面干净**：全仓 0 处 `dangerouslySetInnerHTML`、0 处 `javascript:` URL、0 处 `target=_blank`；帖子/私信/备注/人名等用户内容一律以 React 文本节点渲染（`forum/[id]:47`、`chat-window:278`、`meetups/[id]:86`），`Link href` 全部来自服务端常量或 ID；`<a>` 仅用于文件下载（`venues/page.tsx:87`、`manage-client.tsx:202`），并带 ESLint 注释说明——符合 Next 文档「下载用原生 a」。
- **hook 清理与并发处理总体扎实**：全部 `setInterval/setTimeout/EventSource/window focus` 均有 cleanup（`notification-bell:29-33`、`chat-window:119-122`、`analysis-view:100-102/119`、`live-board:98-101`、`score-desk:27-30`、`draw-ceremony:31-47`、`booking-board:81-89`）；SSE 断线由 EventSource 自动重连 + 30s 兜底；表单/操作普遍用 `busy` 禁用防重复提交（登录、注册、报名、发帖、预约、记分、审批）。
- **状态与空态覆盖较好**：主要列表均有 Empty 文案，操作失败以内联错误展示（比 alert 更友好），记分台每 5s 同步、比分墙每 5s 刷新并在页脚说明；公开比分墙实测免登录可访问（`/tournaments/:id/live` 页面与 `/api/.../live` 均 200），符合「扫码直达」。
- **视觉与主题**：`globals.css` 用 Tailwind 4 `@theme` 定义主题色、球场纹理、切角、脉冲/弹入动画，风格统一；深色 UI 一致性高，移动端大多数表格已放入 `overflow-x-auto`（standings、积分榜、报名名单、看板、审核表）。
- **工程验证**：`tsc --noEmit --incremental false` exit 0；`eslint src` 0 error / 11 warning；生产构建成功（root `docs/reviews/build.log`），无编译错误；`<html lang="zh-CN">`、favicon.ico、基础 title/description 均存在。

## 未覆盖或存疑

- **无头浏览器不可用**：本机 Chrome 存在，但 `--headless` 启动被沙箱拒绝（crashpad `OpenProcess: 拒绝访问`，多次加 `--no-sandbox/--single-process` 仍失败），因此 390px 实际布局、横向溢出、触控目标等只能静态推断，「待验证」项见 P1-3、P3-11、P3-12。
- **登录态页面未做浏览器级验证**：好友/通知/预约/记分台/组织者后台/分析进度等需登录的页面仅静态审查；root 正在 3100 做运行时验证，我仅做未登录只读 GET，未登录已实测接口 401。建议后续用 demo 账号补一次点击流验证（尤其 P0-1、P1-2、P2-4/P2-5/P2-6）。
- **AI 服务未验证**：8100 实测 404（可能未启动），分析结果页的热图/步法/姿态/视频播放、标定交互未实测；`analysis/[id]` 的 `JSON.parse` 异常路径（P3-2）未构造坏数据复现。
- **生产部署时区未知**：P2-7 的严重程度取决于部署机 TZ；本机运行时显示时间为 Asia/Shanghai（`2026/12/6 20:02`），本地无偏移，容器化部署需复核。
- **长列表/大并发性能未压测**：P3-10 关于单循环 256 人约 3.2 万场仅为按公式的代码推断（生成器未看到人数上限），首页赛事量、聊天 100 条上限、通知分页均未做大数据量验证。
- **未审计范围（其他审查员）**：API 鉴权/CSRF/限流、Prisma 查询、AI 服务、数据库与部署；本报告只在涉及前端可见行为时引用接口状态码。`docs/reviews/next.config.ts.orig` 表明 root 运行时验证期间 `next.config.ts` 曾被临时替换，未纳入本报告判断。

## 实测记录

| 检查 | 命令/方式 | 结果 |
|---|---|---|
| 类型检查 | `cd web && ./node_modules/.bin/tsc --noEmit --incremental false` | exit 0，无输出 |
| Lint | `./node_modules/.bin/eslint src` | 0 error / 11 warning（5×`no-img-element`、6×unused import） |
| 生产构建 | root `docs/reviews/build.log`（`next build`，Next 16.4.6 Turbopack） | 成功；所有页面路由均为动态 `ƒ` |
| 页面路由 | `GET http://localhost:3100/{…}` | `/`、`/venues`、`/forum`、`/leaderboard`、`/analysis`、`/friends`、`/report` 等 200；`/bookings`、`/users/nonexistent`、`/tournaments/nonexistent` 404 |
| 默认 404 内容 | `GET /bookings` 后检查 HTML | 含 `404: This page could not be found.`（Next 默认英文页，无中文/无返回入口） |
| 标题一致性 | 抓取 14 个页面 `<title>` | 全部为「羽你有约 — 校园羽毛球赛事平台」 |
| 未登录状态 | `GET /friends`、`/analysis/new`、`/meetups/new`、`/tournaments/new`、`/forum/new` | 均 200 且渲染完整表单/「我的好友（0）…还没有好友」 |
| 未登录接口 | `GET /api/friends`、`/api/bookings/mine` | 401（与页面无登录引导形成反差） |
| 公开比分墙 | `GET /tournaments/:id/live` + `/api/tournaments/:id/live` | 200，免登录可见 |
| 看板深链 | `GET /venues/<id>?date=2026-12-05&court=2&hour=9` | 仍选中「今天」，0 个「已选」；SSR 表格无小时/场地行（board 为 null） |
| 学号公开 | 未登录 `GET /tournaments/<id>?tab=registrations` | HTML 直接含 `202410001…202410012` 等学号 |
| 通知死链 | 代码 `notify.ts:53` + 运行时 `/bookings` | 404，确认死链 |
| 服务端口 | `curl localhost:3000/3100/8100` | 3000 无响应、3100 200（root 验证中）、8100 404 |
| 无头浏览器 | `chrome --headless=new … --screenshot` | crashpad `OpenProcess` 拒绝访问，无法截图（未绕过沙箱） |
