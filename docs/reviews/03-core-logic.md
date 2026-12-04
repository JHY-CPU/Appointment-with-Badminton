# 核心逻辑与数据模型审查报告

审查范围：`web/src/lib` 全部业务模块（`scoring/`、`scheduling/`、`tournament/`、`booking.ts`、`leaderboard.ts`、`notify.ts`、`profile.ts`、`export.ts`、`report.ts`、`meetup.ts`、`social.ts`、`labels.ts`、`poster.ts`）、`prisma/schema.prisma`、`prisma/migrations/*`、`prisma/seed.ts`，以及调用这些库的 `web/src/app/api` 写路径。页面层（`app/**/page.tsx`、`*.tsx`）归前端审查员，本报告只在佐证时引用。
审查方式：只读源码 + 独立验证脚本（`docs/reviews/tmp/`，见末节）；未改源码、未写 `web/prisma/dev.db`（实验全部在 `docs/reviews/tmp/audit.db` 副本上）。

## 结论概览

- 等级数量：**P0 3 / P1 9 / P2 11 / P3 8**；另列 9 项确认正确/亮点。
- 最严重 5 项：
  1. **P0-1 总榜净胜局/净胜分记到 Team.id**：个人净胜局/净胜分恒为 0，榜单出现"未知选手"幽灵行，README 核心口径"胜场→净胜局→净胜分"失效（现有 dev.db 演示数据即可复现）。
  2. **P0-2 WALKOVER 在小组排名/出线中被反向计为"客队胜"**：主队弃权获胜→排名判主队负、客队出线，淘汰赛对阵随之错误。
  3. **P0-3 周期预约"整学期生成"不可用**：受 14 天散客窗口限制，`weeks≥3` 必被拒绝（申请表"2-20 周"形同虚设），审批超窗周被静默跳过。
  4. **P1-1 并发逐分记分丢分**：`applyPoint` 读-改-写无事务/无版本号，实测 10 个并发请求只落 1 分。
  5. **P1-2 移除报名/退赛删除 Team**：已完赛 Match 外键 `SET NULL` → 比分/胜负静默丢失、`status=WALKOVER` 但 `winnerTeamId=null`，榜单与出线被无声破坏。
- 与 README 基准：计分规则、贝格尔/种子/蛇形基本正确；积分榜口径、弃权判定、周期预约、候补校验、多场地排期、导出三表存在实质偏差。

## 问题清单

> 【确认】=代码/实测复现；【风险】=可推演的潜在问题。P0/P1 指核心结果错误或宣称功能不可用。

### P0

**P0-1 总榜净胜局/净胜分记到队伍 ID，个人得分恒 0 并产生幽灵行【确认】**
- 位置：`web/src/lib/leaderboard.ts:79-93`（排序 `117-123`）。
- 证据：
```ts
for (const g of games) {
  const home = entry(m.homeTeam!.id);   // ← 用 Team.id 建统计行
  const away = entry(m.awayTeam!.id);
  if (g.winner === 'home') { home.gamesWon += 1; ... }
```
- 触发/影响：任意 FINISHED 比赛后，`stats` 同时含选手 id（胜场）与队伍 id（局分/得分）；`user.findMany` 查不到队伍 id → 榜单出现 `played=0,wins=0,净胜局>0` 的"未知选手"行；真实选手 `gamesWon/gamesLost/pointsFor/pointsAgainst` 恒 0。实测 dev.db 副本：选手 3 胜但 `gamesWon=0`，另有 9 个队伍 id 幽灵行（净胜局 2~6）。积分榜/个人主页排名口径错误，同分排序退化为"胜场→姓名"。
- 修复：第 79-93 行改为遍历 `homeIds/awayIds` 逐个累加局分/得分（双打两人各一份），删除按 `Team.id` 建行代码。

**P0-2 WALKOVER 在排名/出线中被反向计分【确认】**
- 位置：`web/src/lib/scheduling/standings.ts:55-62`；调用侧 `tournament/dto.ts:145-150`、`tournament/generate.ts:344-353`；写入侧 `tournament/matchOps.ts:150-161`。
- 证据：
```ts
// standings.ts:55-62：只依据 games，没有 winnerTeamId 概念
const homeWin = m.games.filter(g => g.winner === 'home').length >
                m.games.filter(g => g.winner === 'away').length;
if (homeWin) { home.wins += 1; away.losses += 1; }
else { away.wins += 1; home.losses += 1; }   // games=[] 时恒走此分支
```
- 触发/影响：`setWalkover` 只写 `status/winnerTeamId`、不清 `scoreLog`，排名输入只有 `games`。实测 4 人 2 组（每组出线 1）：A 组主队 `c0` 弃权胜 → 排名 `c3(客队) 1 胜/c0 0 胜`，`generateKnockoutStage` 生成 `c3 vs c1`（应 `c0 vs c1`）。"对手没来→判负"这一校园赛事高频操作会直接产出错误出线/冠军；榜单（按 winner 算）与排名（按局分算）互相矛盾。
- 修复：`StandingsInput.matches` 增 `winnerTeamId/status`，WALKOVER 按 winner 计胜（建议约定 21-0/21-0 计入局分净胜分）；dto 与 generateKnockoutStage 同步。

**P0-3 周期预约"整学期"不可用【确认】**
- 位置：`app/api/bookings/recurring/route.ts:55-57`、`lib/booking.ts:10,128`、`app/api/bookings/recurring/[id]/review/route.ts:57-72`。
- 证据：
```ts
// recurring/route.ts:55-57：dates 从"下一个 weekday"起每周 +7 天
const dates = upcomingDatesForWeekday(weekday, weeks);
const invalid = dates.find((d) => !bookableDates().includes(d));
if (invalid) return fail(`生成的日期超出可预约范围（${invalid}），请减少周数`);
// booking.ts:10/128：散客窗口 14 天，bookCourt 同样按此拒绝
export const BOOKABLE_DAYS_AHEAD = 14;
```
- 触发/影响（today=2026-12-03 实测表）：`weeks=2` 仅当 weekday≠今天成立；同 weekday 时第二周 12-17 超 12-16 窗口；**任意 weekday 下 `weeks≥3` 必失败**（第三周 ≥ today+15 > today+13）。审批侧逐周 `bookCourt` 仍受 14 天限制，超窗周记录 skipped 静默跳过。UI"2-20 周"、README"整学期"均无法达成。
- 修复：周期预约不复用散客 `bookableDates()` 窗口，改用学期/自定义窗口；生成走内部写入路径（仍校验冲突/限额）。

### P1

**P1-1 并发逐分记分丢分（读-改-写无事务/无版本）【确认】**
- 位置：`web/src/lib/tournament/matchOps.ts:81-107`。
- 证据：
```ts
const log = parseScoreLog(m.scoreLog);   // 读
log.push(side);
await db.match.update({ where: { id: m.id }, data: { scoreLog: serializeScoreLog(log), ... } }); // 写
```
- 触发/影响：`Promise.all(10 × applyPoint(home))` → 10 个请求全返回 ok，但 scoreLog 仅 `["home"]`（长度 1）；顺序 10 次则长度 10。双击/重试/多端记分会丢分，直播比分与赛果、排名、排行榜连锁错误。修复：事务内重读后写，或 `updateMany({where:{id,updatedAt}})` 乐观锁重试，或按场加串行锁。

**P1-2 移除报名/退赛删除 Team 静默破坏已完赛成绩【确认】**
- 位置：`app/api/tournaments/[id]/registrations/route.ts:36-46`、`register/route.ts:87-98`；`prisma/migrations/20261128150551_init/migration.sql:93-95`（SET NULL）。
- 证据：
```ts
case 'remove':
  await db.registration.update({ where: { id: reg.id }, data: { status: 'WITHDRAWN', teamId: null } });
  if (reg.teamId) { const n = await db.registration.count({ where: { teamId: reg.teamId, status: { not: 'WITHDRAWN' } } });
    if (n === 0) await db.team.delete({ where: { id: reg.teamId } }); }   // ← 有比赛引用也照删
```
- 触发/影响（实测）：小组赛结束后移除某队选手 → 其比赛 `homeTeamId=null`、`winnerTeamId=null`、`status` 仍 WALKOVER，排名中该场消失（另一方 played 1→0、胜场消失）；接口无赛事状态校验，FINISHED 赛事可执行。已发布成绩静默变化且无退赛标记。修复：禁止删除被 Match 引用的 Team，改用 WITHDRAWN 标记+排名规则处理；`remove` 限制在 REGISTRATION/GROUPING。

**P1-3 场地分配不可靠：BYE 轮错位 + 同轮复用同一场地【确认】**
- 位置：`tournament/generate.ts:68-95`（BYE 不建场次）、`144-153`（分配映射）；`scheduling/schedule.ts:9-19`。
- 证据：
```ts
const waveSizes = bracket.rounds.map((_r, r) =>
  [...createdIds.keys()].filter((k) => Number(k.split('-')[0]) === r).length);
for (const a of assignCourts(waveSizes, courtCount)) {
  const id = createdIds.get(`${a.round - 1}-${a.matchIndex}`);  // matchIndex 是压缩序号，非 bracket 原始 index
```
- 触发/影响（实测）：6 人淘汰赛（首轮仅 idx1/idx3 真实场）→ idx1 courtNo=2、**idx3 courtNo=null**；5 人时唯一首轮真实场无场地号，7 人整体错位。另 `courtNo:(i%courtCount)+1`（`generate.ts:241,301`）在同轮场次>场地数时重复：6 队单循环 2 场地第 1 轮实测 `[1,2,1]`。首轮轮空者晋级的赛事无场地/标错；同轮两场共用场地无法执行；也无休息时间概念。修复：按 createdIds 实际 key 排序分配；同轮超场地数拆子波次；补间隔/休息说明。

**P1-4 "每人每天上限"跨场馆累计，与"在本馆"提示矛盾【确认】**
- 位置：`web/src/lib/booking.ts:160-166`。
- 证据：`const mine = await tx.booking.findMany({ where: { userId, date } });`（无 `venueId`）；`used = mine.reduce(...)`；超限文案为"每人每天在本馆最多预约…"。
- 触发/影响（实测）：A 馆约 2h 后去 B 馆约 3h（B 馆上限 4h）被拒"你今天已约 2 小时"；两馆合计 5h>4h，按"场馆级设置"语义应分别允许。多场馆场景合法预约被拒。修复：`where` 加 `venueId`；若确为全校合计则改文案与字段语义。

**P1-5 赛事已 FINISHED 后仍可悔分/重置/判负【确认】**
- 位置：`tournament/matchOps.ts:110-134`（undo）、`137-147`（reset）、`150-161`（walkover）。
- 证据：`applyPoint` 有 `m.tournament.status !== 'IN_PROGRESS'` 拒绝（83 行）；`undoPoint/resetMatch/setWalkover` 只校验 match 状态与下一场，不校验 tournament.status。
- 触发/影响（实测）：`tournament.status=FINISHED` 下 `undoPoint` 成功把已完赛比赛改为 `IN_PROGRESS`、`winnerTeamId=null`；`setWalkover` 可给 READY 场次判负。已发布名次可被任意追溯篡改且无审计（HTTP 直调可绕过前端隐藏）。修复：三个写操作统一校验赛事 IN_PROGRESS，或引入显式"解锁成绩"动作并留痕。

**P1-6 预约"双保险"第二层名不副实：唯一约束覆盖不到多时段重叠【确认缺陷/并发风险】**
- 位置：`prisma/schema.prisma:244`；`web/src/lib/booking.ts:144-158`。
- 证据：`@@unique([venueId, courtNo, date, startHour])` 只锁 startHour；重叠 `[9,11)`/`[10,12)` startHour 为 9/10 → 唯一键不同，DB 层在任何并发下都拦不住；真正防线只有事务内区间查询。
- 触发/影响：实测顺序、同进程并发（3 轮×2）、两个独立 PrismaClient 自然并发（6 轮）都只成功 1 单（SQLite 写串行化使后者读到已提交记录，抛 BookingError）；但人为强制两事务"都先 SELECT 再写"出现 >60s 锁等待、测试超时，说明多进程/多实例下无隔离保证；副本 `PRAGMA journal_mode=delete`。README"同时段绝不可能双订"的第二层不成立。修复：按小时落库（每小时一行+唯一约束）或 DB 触发器；多实例前迁 PostgreSQL/加分布式锁；SQLite 事务用 `BEGIN IMMEDIATE` + busy timeout + 友好重试。

**P1-7 团体赛排兵布阵校验漏洞【确认】**
- 位置：`tournament/team.ts:92-131`。
- 证据：`const all=[...aPlayers,...bPlayers]; if (new Set(all).size!==all.length) throw ...` 只查单场内部重复；`for (const uid of all) if (!approvedIds.has(uid))` 只查"已报名"，不校验属于 `sides.A/B`；性别仅处理 MS/WS/XD（108-130），MD/WD 无校验；无兼项/跨队校验。
- 触发/影响：A 队选手可填进 B 队某场；同一人可同时出现在 A 队男单与 B 队女双；可派未进 A/B 名单者；可打满 5 场；男双可排女选手。修复：每场校验 aPlayers⊆sides.A 且人物全局仅属一队；同一 user 最多 N 场；MD/WD 性别校验；lineup 与 sides 双向一致。

**P1-8 管理员修改开放时段产生"幽灵预约"【确认】**
- 位置：`app/api/venues/[id]/route.ts:37-51`（courtCount 有 ghost 校验）vs `53-84`（openHour/closeHour/maxHours 无）。
- 证据：courtCount 缩小时统计 `Booking.courtNo>courtCount && date>=today` 并拒绝；`if (body.openHour!==undefined) data.openHour=openHour;` 等直接落库，无既有预约检查。
- 触发/影响：closeHour 22→10 / openHour 7→12 后，已有未来预约不在看板 `hours`（`booking.ts:79-82`）显示，用户无法查看/取消，但提醒、统计、候补仍存在；`maxHoursPerBooking` 调小不影响既有超长预约。修复：时段/上限变更同样统计受影响未来预约并拒绝/提示，或自动取消+通知。

**P1-9 团体榜口径按小场（rubber）而非五场三胜【口径风险】**
- 位置：`web/src/lib/leaderboard.ts:281-293`；对照 `poster.ts:26-35`、`live-board.tsx:145-152`、`tournaments/[id]/page.tsx:303-310`。
- 证据：`for (const m of matches) { ... bump(entries, winnerName,...).win(); }` —— 每场 TEAM 小场（男单/女单/…）记一次胜负；5-0 的对抗赛给 A 队记 5 胜 0 负，3-2 记 3 胜 2 负。README"团体对抗赛中的代表队战绩"若指五场三胜整体结果则不成立；且总比分逻辑在 `poster` 与多个页面各自重算，存在口径漂移。修复：明确口径；若按对抗赛，应在 lib 提供 tie 聚合供页面/海报/榜单共用。

### P2

**P2-1 双打/混双水平分（seedScore）未同步，蛇形分组按 id 顺序【确认】** 位置：`tournament/generate.ts:175-214`。SINGLES 分支有 `if (reg.team.seedScore!==reg.seedScore) await db.team.update(...)`（178-187）；`else` 分支只 `byId.set(...)`（201-209），建队入口（`register/route.ts:46-53`、`registrations/route.ts:104-111`）也不写 seedScore。反例：双打 8 对水平分 100~800，生成时全部 0 → `seededTeams` 退化为 id 排序，种子位/蛇形失效。修复：双打以两名报名者水平分（均值/较高者）回写 Team.seedScore。

**P2-2 学期报告在 2 月、8 月生成空报表【确认】** 位置：`lib/report.ts:16-21`。`if (m>=2&&m<=7) return new Date(year,2,1); if (m>=8) return new Date(year,8,1);` 使 2 月起点=3/1、8 月起点=9/1（均为未来），而 `computeSemesterReport` 按 `updatedAt>=start` 查询。实测 2027-02-15、2027-08-20 起点在未来 → 全部统计 0；注释"秋季 8 月-次年 1 月"与 9/1 起始也不符。修复：秋季起点改 8/1；2 月归上一秋季或按校历定义；`start>now` 兜底上一学期。

**P2-3 导出"三张工作表"不总成立，阶段标签错误【确认】** 位置：`lib/export.ts:53-69,74-93`。`m.stage==='KNOCKOUT'?'淘汰赛':'小组赛'` 会把 TEAM 标成"小组赛"；`if (bundle.standings.length>0)` 才建"排名"表。实测 KNOCKOUT 样本导出仅 `赛程`+`报名名单` 2 张（无排名）；TEAM 因 `dto.ts:136` 直接返回空 standings，同样只有 2 张。修复：阶段映射表；淘汰赛输出名次表或更新 README 描述；`scoreText` 补 WALKOVER 展示。

**P2-4 单循环排名同分回退顺序用"比赛出现顺序"而非种子序【确认】** 位置：`tournament/dto.ts:163-180`、`scheduling/standings.ts:65-72`。无分组时 `teamMap` 由 matches 遍历顺序建立，再作为 `teamIds` 传入，standings 以该下标作最后 tiebreak。反例：6 队单循环首轮 pair 顺序 (0,5),(1,4),(2,3)，同分回退序为 `0,5,1,4,2,3` 而非 0..5。修复：单循环也按 seed 升序构造 teamIds。

**P2-5 通知去重键含 `Date.now()` 不幂等，`notify` 静默吞错【风险】** 位置：`lib/notify.ts:87,105,29-35`。`dedupeKey: \`post-reply-${postId}-${Date.now()}\``、`meetup-join-...-${Date.now()}` 在重试/双击时重复通知；`notify()` `try{create}catch{}` 连 FK/连接错误也吞掉，通知丢失无法排查。修复：用稳定业务 id（replyId/participantId/requestId）作 key；仅捕获 P2002。

**P2-6 候补加入绕过预约参数校验，可写非法区间且无唯一约束【确认】** 位置：`lib/booking.ts:227-271`。只校验场馆/日期/14 天/未来/重复/自己已约/数量，未校验 courtNo 范围、startHour 开放时段、`endHour>startHour`、时长上限；查重是 findFirst+create，无 `@@unique`。实测 `{startHour:15,endHour:14}` 成功落库，`processWaitlist` 调 `bookCourt(hours=-1)` 永远失败被跳过；并发可重复排队。修复：抽公共校验供 bookCourt/joinWaitlist 共用；加唯一约束。

**P2-7 取消→候补递补非事务、处理上限/静默失败【风险】** 位置：`lib/booking.ts:195-220,304-337`。`cancelBooking` 先 `booking.delete` 再 `await processWaitlist`（不同事务）；`processWaitlist` `take:30` 且 `try{bookCourt}catch{continue}`；bookCourt 成功与 `waitlistEntry.update(FULFILLED)` 非原子。并发取消可能重复/漏递补；第 30 名后要等下次取消；FULFILLED 更新失败会留下"有预约仍 WAITING"卡死项。修复：单事务完成取消+队首+建预约+置状态；按释放时段过滤候选。

**P2-8 周期审批非原子 + 备注字符串误判来源【确认】** 位置：`app/api/bookings/recurring/[id]/review/route.ts:18-78`、`lib/booking.ts:202-216`。审批先 `findUnique` 判 PENDING（23 行）再逐周 bookCourt、最后 update（75-78），无事务/条件更新 → 双管理员并发可重复生成（P2002 被 catch 成"未知错误"）；按审批日重算日期忽略 `startDate`（44-53）。`cancelBooking` 用 `booking.note.includes('周期预约')` 识别来源，而 note 是用户可控（`bookCourt:176` 截取用户输入）。实测：普通预约备注"周期预约作业讨论"取消后向所有管理员推送"周期预约时段已被取消"。修复：审批前 `updateMany({where:{id,status:'PENDING'}})` 条件占位；Booking 增 source 列。

**P2-9 演示种子数据不可重复执行【确认】** 位置：`prisma/seed.ts:28-40,64-82`。清理列表不含 WaitlistEntry/RecurringBooking/Friendship/DirectMessage；演示赛事每次 `tournament.create`。重复执行会叠加"演示·校园羽毛球新生杯"；若演示玩家已有候补/周期/好友/私信，`user.deleteMany` 会因 FK RESTRICT 失败中断。修复：按 name upsert/先删同名；补齐依赖表清理；demo 段包事务。

**P2-10 状态字段全 String 无枚举/CHECK，跨入口校验不一致【确认】** 位置：`prisma/schema.prisma:17,45-46,57,79,134,217,292,314,332` 等。`gender/role/type/format/status/stage` 均 String，SQLite 无 CHECK；已发现候补绕过 bookCourt 校验（P2-6）、matchOps 部分入口不校验赛事状态（P1-5）、场馆设置可让既有行越界（P1-8）；排名按白名单字符串过滤，非法状态会静默变"非完赛"。修复：核心状态改 enum 或迁移加 CHECK；集中状态机/校验层。

**P2-11 强制完赛留下未完成场次，榜单/海报静默缺数据【确认】** 位置：`app/api/tournaments/[id]/route.ts:42-49`。`finish` 仅在 `body.force===true` 时跳过 `unfinished` 检查置 FINISHED；未完成场次保持 READY/PENDING，而榜单/海报按 FINISHED/WALKOVER 过滤 → 赛事显示"已结束"但缺成绩、海报可能无冠亚季军，无未完赛标记。修复：force 时把剩余场次标为取消/双弃权并记录，或详情长期展示"N 场未完赛"。

### P3

**P3-1 局内间歇提示 8 分后永久 true，UI 徽标常驻【确认】** 位置：`scoring/engine.ts:65-66`。`intervalDue = !finished && Math.max(cur.a,cur.b) >= r.intervalAt` —— 领先方到 8 后 9-1、10-9 等仍 true；`live-board.tsx:72`、`score-desk.tsx:183` 据此长期显示"间歇"。修复：暴露一次性事件（`max===intervalAt` 的那一分）或 `intervalReached+intervalTaken`。

**P3-2 决胜局换边、局间 120 秒未实现（注释宣称）【确认】** 位置：`scoring/rules.ts:24-26`、`engine.ts:14-24`。注释写"局间 120 秒；决胜局先到 8 分交换场地"，但 MatchSnapshot 无换边/局间字段；真实 BWF 3×15 含该规则。修复：实现需在快照/scoreLog 增换边提示与计时，否则修正注释。

**P3-3 判负比分展示口径错误【确认】** 位置：`lib/profile.ts:69-77`、`lib/labels.ts:53-58`。`let score='判负'` 不分我方胜/负（`won` 正确）；`formatScore` 对 WALKOVER 返回空串。修复：按 `winnerTeamId` 输出"胜（弃权）/负（弃权）"。

**P3-4 海报季军口径（无三四名决赛）【确认】** 位置：`lib/poster.ts:45-52`。`third = semis.filter(m => m.status==='FINISHED' && m.winnerTeamId).map(...)` 仅 FINISHED 半决赛败者，WALKOVER 被淘汰者缺失；系统无三四名决赛（README 未要求，但需口径说明）。修复：半决赛败者不区分 FINISHED/WALKOVER；文档说明"并列季军"。

**P3-5 学期报告预约统计口径偏差【确认】** 位置：`lib/report.ts:79-80`。`booking.findMany({where:{userId,createdAt:since}})`，而取消会删除 Booking（`booking.ts:202`）→ 统计的是"当前仍有效预约"而非学期实际打球时长，且包含为下学期预约。修复：按 `date` 落在学期区间统计，保留取消记录或加 count 字段。

**P3-6 逻辑外键悬挂 + 关键索引缺失【确认】** 位置：`schema.prisma:137-138`（nextMatchId/nextMatchSlot 无 relation）、`:293`（fulfilledBookingId）、`:316`（reviewedById）、`:153`（AnalysisTask.matchId）；索引缺失：`:244`（Booking 仅唯一键）、`:84`（Registration 无 teamId）、`:331`（Friendship 无 requesterId）、`:143`（Match 无 groupId/stage）、Team.tournamentId。实测索引仅 23 个：看板 `venueId+date` 只能用到唯一键的 venueId 前缀；退赛统计按 teamId、好友按 requesterId 全表扫描。修复：补 relation/清理逻辑与上述索引。

**P3-7 生成器事务边界、并发竞态与格式分支【确认】** 位置：`tournament/generate.ts:170-220,328-329,267-271,226-266`。建 Team/写 Registration 在 `$transaction` 外 → 事务失败留半初始化队伍；生成淘汰赛先 count 再 create 无唯一约束兜底 → 双管理员可生成两份 KO；`groupCount=min(t.groupCount,floor(teams/2))` 静默缩组（仅 =1 时 warning）；TEAM 误调生成接口会报"有效参赛队伍不足"而非"该赛制不支持"。修复：建队纳入事务；`(tournamentId,round,matchIndex,stage)` 加唯一约束；变化加 warning；显式拒绝 TEAM。

**P3-8 通知只读一致性与扫描冗余【确认】** 位置：`app/api/notifications/[id]/route.ts:8-18`（仅删除）、`app/api/notifications/read-all/route.ts:9-13`（仅全读）、`lib/notify.ts:119-163`。无单条已读接口；删除提醒后 `scanNotifications` 在窗口期内以相同 dedupeKey 重建；MATCH_READY 扫描对所有 READY 场次 `take:10` 生成"即将上场"，无时间/轮次/场地约束，赛事大时会刷无关通知。修复：增加单条已读；删除改软删/已读标记；扫描增加"当前轮次/场地在用"过滤。

## 测试覆盖缺口（按模块，建议用例）

- 现状：仅 5 个测试文件 62 例，全部在 `scoring/engine.test.ts`、`scheduling/{roundRobin,knockout,grouping,standings}.test.ts`；`booking/leaderboard/notify/profile/export/report/tournament/{generate,matchOps,team}/dto/poster` **零测试**。实测 `npx vitest run --pool=threads` 62/62 通过、`npx tsc --noEmit` 通过，但覆盖不到上述 P0/P1。
- scoring：补 `intervalDue` 间歇后/换局重置；三局决胜局换边提示；WALKOVER 与 scoreLog 交互；非法/多余分数；21-19、30-28 等边界可达性（本次已脚本验证但未入库）。
- scheduling：`computeStandings` 的 WALKOVER（空/部分 games）、退赛剔除、同分回退、2 队/1 组退化；`roundRobinRounds` 主客平衡、场地分配；`grouping` 奇数/不等组、missing rank；`qualifierSeedOrder` 穷举（本次已穷举 g 1-8/adv 1-4，仅退化 g=1 失败）。
- tournament：`generateSchedule` 3/5/6/7 队集成（断言首轮每场有 courtNo、nextMatchId/slot 正确、BYE 晋级）；重生成幂等；`matchOps` 的 feed/unfeed、walkover→reset/undo、FINISHED 拒写、并发 applyPoint；`saveLineup` 跨队/性别/兼项反例。
- booking：多时段重叠与唯一约束不匹配；跨馆每日上限；并发同进程/多 client；候补非法参数/重复排队；取消→递补顺序与原子性；周期预约 weeks=2/3/20 与 14 天窗口（本次已脚本验证失败）；改场馆时段对既有预约影响。
- leaderboard/profile：总榜幽灵行、净胜局/净胜分排序、WALKOVER 计入、团体榜口径、500 名后排名；`profile` 判负展示、我的视角比分翻转。
- notify：dedupeKey 并发/稳定键、扫描幂等、删除后重建、吞错。
- export/report：各赛制工作表数量与表头、TEAM 阶段标签、公式注入、学期起点 2/8 月、预约统计口径。
- schema/seed：`seed --demo` 连续执行两次；删除 Team 后排名/榜单；迁移与 schema 列/索引一致性比对。

## 已确认正确/亮点

- 计分规则与真实 BWF 一致：3×15（15 分、14 平净胜 2、20 平先到 21、局内领先方 8 分间歇，2027-01-04 生效）与 3×21（21 分、29 平 30 封顶、11 分间歇）均与官方公告相符（[BWF Key Changes](https://bwfbadminton.com/news-single/2026/04/26/key-changes-under-the-3x15-scoring-system)、[新华社](https://english.news.cn/20260426/1b4f8a0ad0fc41c6ad59b7eca2c34c2e/c.html)）；`isGameOver` 正确，实测 21-19（BWF_15）、30-28（BWF_21）等"理论可达"边界判定正确。
- 逐分回放 + 悔分机制设计优秀：只存 scoreLog、由引擎推导局分/胜负，天然避免非法比分；赛后多余分数被忽略；`parseScoreLog` 容错。
- 贝格尔单循环：任意两队恰交手一次、奇数队每队轮空一次、轮数正确（单测覆盖 2-12 队）。
- 淘汰赛种子排位：标准序列（8 人 [1,8,4,5,2,7,3,6]）、1/2 号不同半区、BYE 只给高种子、`nextMatchId/nextMatchSlot` 连线正确（实测 6 人 bracket 连线正确）。
- 蛇形分组与跨组出线排位：`qualifierSeedOrder` 穷举 `groupCount 2-8 × advance 1-4` 首轮无同组内战全部通过（仅 1 组退化情形，业务不可避）。
- 预约核心校验：顺序重叠（[9,11) 后 [10,12) 被正确拒绝）、日期格式、14 天窗口、时段/单笔上限、非整数/负值/越界均有校验；单进程并发下实测无双订。
- 通知 dedupe 唯一约束 + 扫描型通知确定性 key（booking-remind、match-ready）幂等；并发同 key 静默去重。
- 迁移与 schema 一致：`prisma validate` 通过；`_prisma_migrations` 8 条全部 applied、无 rolled_back；`PRAGMA table_info` 18 张表列与 schema 完全一致；索引与 `@@index` 声明一致。
- 导出未发现公式注入：实测 ExcelJS 对 `=1+1`、`-2+3` 等用户可控字段以字符串类型写入（`type=String, formula=null`），xlsx 中不会执行；未来若改 CSV 导出需另行转义。

## 未覆盖或存疑

- `npx prisma migrate status` 因沙箱禁止 spawn（`schema-engine-windows.exe ... EPERM`）未能执行；迁移一致性改用 `validate`+`_prisma_migrations`+`PRAGMA table_info/index_list` 人工比对（未发现漂移）。
- `npx tsx` 因 esbuild 子进程 EPERM 不可用，验证脚本改用临时 vitest 配置驱动（`docs/reviews/tmp/vitest.config.mts`）；临时文件均在 `docs/reviews/tmp/`，未污染源码。
- SQLite 并发只验证了"单进程单 client""同进程双 client""两个独立 PrismaClient 自然并发"；多进程/多实例（Docker 多副本）及锁等待（强制交错时 >60s 超时）未在真实部署验证，属 P1-6 风险。
- 换边/局间计时仅注释无实现，无法验证真实 BWF 全流程（README 未列为验收项）。
- 页面层（比分墙/记分台/团体总比分展示/抽签仪式）归前端审查员；本报告仅引用其消费 lib 的方式。
- `app/api` 中 forum/meetup/chat/analysis 等非核心库写路径未逐条审查（约球满员锁定、帖子回复计数、AI 任务绑定由其他审查线覆盖）。
- seed 对现有 `dev.db` 脏数据的影响未实测（实验在副本上进行，避免触碰运行中的 `web/prisma/dev.db`）。

## 实测记录

临时文件（均在 `docs/reviews/tmp/`）：`verify.test.ts`（算法）、`verify-algos.ts`（tsx 因 EPERM 失败后的遗留）、`verify-db.test.ts`、`verify-db2.test.ts`、`verify-db3.test.ts`、`verify-export.test.ts`、`verify-migrations.test.ts`、`vitest.config.mts`、`audit.db`（`web/prisma/dev.db` 副本）、`vitest-*.log`、`tsc.log`。运行方式：`cd web && DATABASE_URL="file:../../docs/reviews/tmp/audit.db" npx vitest run --pool=threads --config ../docs/reviews/tmp/vitest.config.mts`。

1. `cd web && npx vitest run --pool=threads` → `Test Files 5 passed, Tests 62 passed`，EXIT 0（与 README"62 例"一致）。
2. `cd web && npx tsc --noEmit` → EXIT 0（无类型错误）。
3. `npx prisma validate` → "The schema ... is valid"，EXIT 0；`npx prisma migrate status` → `spawn EPERM`，EXIT 1（环境限制）。
4. 算法脚本：Berger 6 队 `0 号队伍 5/5 轮为 home`；淘汰赛 5/6/7 人首轮场地错位（6 人 idx1→court2、idx3→null）；`qualifierSeedOrder` 除 g=1 外全部通过；BWF_15 21-19 / BWF_21 30-28 可达且正确；`computeStandings({games:[]})` 把 WALKOVER 主队胜算成客队胜；`semesterStart(2027-02-15/08-20)` 起点在未来；周期预约 `weeks=3` 全部超 14 天窗口。
5. DB 副本脚本：顺序 `[9,11)+[10,12)` 被事务重叠校验拒绝（BookingError）；A 馆 2h+B 馆 3h 跨馆被拒；候补 `15:00-14:00` 成功落库；备注含"周期预约"的普通预约取消触发管理员通知；`computeLeaderboard` 出现 9 个 team-id 幽灵行且真实选手净胜局=0；FINISHED 赛事 undo/setWalkover 成功；同进程 3 轮并发预约均只 1 单成功；两个 PrismaClient 自然并发 6 轮均只 1 单成功（后者看到 `overlap 9-11`）。
6. 集成脚本：6 人淘汰赛生成 5 场，首轮真实场 idx3 `courtNo=null`；6 队 2 场地单循环第 1 轮 courts=`[1,2,1]`；WALKOVER 后小组出线为错误队伍（`koMatches: c3 vs c1`）；删除退赛后 group match `homeTeamId=null, winnerTeamId=null, status=WALKOVER`、排名该场消失；并发 10 次 `applyPoint` → `scoreLogLength=1`；导出用户可控字段为 String（无 formula）；KNOCKOUT 样本导出仅 2 张表；`_prisma_migrations` 8 条 applied 无回滚。
7. 未执行：`git` 相关操作、启动任何端口服务、修改源码/`web/prisma/dev.db`、`git commit/checkout`。
