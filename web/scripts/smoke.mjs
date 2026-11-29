// 端到端冒烟测试：模拟一场完整比赛的 API 流程
// 用法：BASE=http://127.0.0.1:3100 node scripts/smoke.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

let cookie = '';
let passed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ❌ ${name} ${detail}`);
  }
}

async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const c of setCookie) {
    if (c.startsWith('session=')) cookie = c.split(';')[0];
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  console.log(`\n烟雾测试 → ${BASE}\n`);

  // 1. 首页可访问
  const home = await fetch(BASE + '/');
  check('首页渲染 200', home.status === 200);
  const html = await home.text();
  check('首页包含品牌', html.includes('羽你有约'));

  // 2. 管理员登录
  const login = await req('POST', '/api/auth/login', {
    account: 'admin@demo.cn',
    password: 'admin123',
  });
  check('管理员登录', login.json.ok === true, JSON.stringify(login.json));

  // 3. 找到演示赛事
  const list = await req('GET', '/api/tournaments');
  const t = (list.json.data ?? []).find((x) => x.name.includes('演示'));
  check('找到演示赛事', Boolean(t));

  // 4. 审核全部报名（12 人）
  const detail = await req('GET', `/api/tournaments/${t.id}`);
  const regs = detail.json.data.registrations.filter((r) => r.status === 'PENDING');
  check('12 人待审核', regs.length === 12, `实际 ${regs.length}`);
  for (const r of regs) {
    await req('PATCH', `/api/tournaments/${t.id}/registrations`, {
      action: 'approve',
      registrationId: r.id,
    });
  }
  const after = await req('GET', `/api/tournaments/${t.id}`);
  check(
    '全部审核通过',
    after.json.data.registrations.every((r) => r.status === 'APPROVED'),
  );

  // 5. 关闭报名 + 生成赛程
  await req('PATCH', `/api/tournaments/${t.id}`, { action: 'close-registration' });
  const gen = await req('POST', `/api/tournaments/${t.id}/generate`);
  check('生成赛程成功', gen.json.ok === true, JSON.stringify(gen.json));
  check(
    '4 组循环共 12 场（每组 3 队打 3 场）',
    gen.json.data?.matchCount === 12,
    `实际 ${gen.json.data?.matchCount}`,
  );

  const d2 = await req('GET', `/api/tournaments/${t.id}`);
  check('状态 → SCHEDULED', d2.json.data.tournament.status === 'SCHEDULED');
  check('生成 4 个小组', d2.json.data.groups.length === 4);
  const waveRounds = [...new Set(d2.json.data.matches.map((m) => m.round))];
  check('小组赛 3 轮波次', waveRounds.length === 3, `实际 ${waveRounds.length}`);
  const courtNos = d2.json.data.matches.map((m) => m.courtNo);
  check('场地已分配', courtNos.every((c) => c >= 1 && c <= 3));

  // 6. 开赛
  await req('PATCH', `/api/tournaments/${t.id}`, { action: 'start' });

  // 7. 记分：第一场 2-0（15-9, 15-9），BWF_15 规则
  const first = d2.json.data.matches[0];
  check('首场双方确定', first.homeTeamId && first.awayTeamId);

  async function points(side, n) {
    let r;
    for (let i = 0; i < n; i++) {
      r = await req('PATCH', `/api/matches/${first.id}`, { op: 'point', side });
      if (!r.json.ok) throw new Error(`记分失败: ${r.json.error}`);
    }
    return r;
  }
  // 第一局：away 先得 9 分，home 连得 15 → 15-9
  await points('away', 9);
  let r = await points('home', 15);
  check(
    '第一局 15-9 结束',
    r.json.data.match.score.games[0]?.a === 15 && r.json.data.match.score.games[0]?.b === 9,
    `实际 ${JSON.stringify(r.json.data.match.score.games[0])}`,
  );

  // 第二局：away 先得 9 分，home 再得 15 → 15-9，比赛 2-0 结束
  await points('away', 9);
  r = await points('home', 15);
  check('第二局结束 → 比赛完成', r.json.data.match.status === 'FINISHED');
  check('胜者 = 主队', r.json.data.match.winnerTeamId === r.json.data.match.homeTeamId);

  // 8. 悔分与恢复
  const undo = await req('PATCH', `/api/matches/${first.id}`, { op: 'undo' });
  check('悔 1 分 → 比赛回到进行中', undo.json.data.match.status === 'IN_PROGRESS');
  const redo = await req('PATCH', `/api/matches/${first.id}`, { op: 'point', side: 'home' });
  check('再记 1 分 → 恢复完成', redo.json.data.match.status === 'FINISHED');

  // 9. 淘汰赛：小组赛未全部结束时应拒绝
  const koEarly = await req('POST', `/api/tournaments/${t.id}/generate-knockout`);
  check(
    '小组赛未完时拒绝生成淘汰赛',
    koEarly.json.ok === false && koEarly.json.error.includes('未结束'),
  );

  // 10. 公开比分墙
  const live = await req('GET', `/api/tournaments/${t.id}/live`);
  check('比分墙免登录可访问', live.json.ok === true);
  check(
    '完赛场次进入最近结束',
    live.json.data.recentFinished.some((m) => m.id === first.id),
  );
  check(
    '小组排名已产出（每组均有数据）',
    live.json.data.standings.length === 4 &&
      live.json.data.standings.every((g) => g.rows.length === 3),
  );
  const winnerRow = live.json.data.standings
    .find((g) => g.rows.some((row) => row.teamId === first.homeTeamId))
    ?.rows.find((row) => row.teamId === first.homeTeamId);
  check('获胜队伍记 1 胜', winnerRow?.wins === 1, `实际 ${winnerRow?.wins}`);

  // 11. 普通用户注册 + 报名 + 撤销
  cookie = '';
  const stamp = Date.now();
  const reg = await req('POST', '/api/auth/register', {
    email: `smoke${stamp}@test.cn`,
    password: 'smoke123',
    name: '冒烟选手',
    studentId: `S${stamp}`,
  });
  check('新用户注册', reg.json.ok === true);
  const join = await req('POST', `/api/tournaments/${t.id}/register`, {});
  check('赛事已截止报名时拒绝', join.json.ok === false);

  // 12. 未登录访问管理接口被拒
  cookie = '';
  const noAuth = await req('PATCH', `/api/tournaments/${t.id}`, { action: 'finish' });
  check('未登录改状态被拒', noAuth.status === 403 || noAuth.status === 401);

  console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length > 0) {
    console.log('失败项：', failures.join(' | '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('烟雾测试异常：', e.message);
  process.exit(1);
});
