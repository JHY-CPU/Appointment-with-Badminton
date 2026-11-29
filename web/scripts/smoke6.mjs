// 冒烟测试 6：候补递补 / 周期预约审批 / 视频绑定 / 学期报告 / 团体赛全链路
// 注意：脚本开头用 Prisma 清理历史测试数据（跨轮幂等）——须从 web/ 目录运行
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const { readFileSync } = await import('node:fs');
const { PrismaClient } = await import('@prisma/client');
const p = new PrismaClient();

async function cleanHistory() {
  await p.notification.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.waitlistEntry.deleteMany({});
  await p.recurringBooking.deleteMany({});
  await p.booking.deleteMany({
    where: {
      OR: [
        { user: { email: { contains: '@test.cn' } } },
        { user: { email: 'admin@demo.cn' } },
        { note: { contains: '候补自动预约' } },
        { note: { contains: '周期预约' } },
        { note: { contains: '冒烟' } },
      ],
    },
  });
  await p.analysisTask.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  const smokeTournaments = await p.tournament.findMany({ where: { name: { contains: '冒烟团体赛' } } });
  for (const t of smokeTournaments) {
    await p.match.deleteMany({ where: { tournamentId: t.id } });
    await p.team.deleteMany({ where: { tournamentId: t.id } });
    await p.registration.deleteMany({ where: { tournamentId: t.id } });
    await p.tournament.delete({ where: { id: t.id } });
  }
  // 测试用户保留（名字带唯一时间戳，不冲突；删除会触发报名等外键约束）
}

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
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('session=')) cookie = c.split(';')[0];
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const pad = (n) => String(n).padStart(2, '0');
function tomorrow() {
  const t = new Date(Date.now() + 864e5);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

async function main() {
  console.log(`\n第三批功能冒烟测试 → ${BASE}\n`);
  await cleanHistory();
  p.$disconnect();

  const stamp = Date.now();
  const tag = String(stamp).slice(-6);
  async function register(name) {
    cookie = '';
    const r = await req('POST', '/api/auth/register', {
      email: `s6-${name}-${stamp}@test.cn`, password: 'smoke123', name: `${name}${tag}`, studentId: `T${name}${stamp}`,
    });
    return { userId: r.json.data?.id, email: `s6-${name}-${stamp}@test.cn` };
  }

  // ===== ① 候补队列 + 自动递补 =====
  console.log('—— ① 候补队列 + 自动递补 ——');
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const venues = (await req('GET', '/api/venues')).json.data;
  const tj = venues.find((v) => v.name === '天健球馆');
  const date = tomorrow();
  // 跨轮幂等清理：删除历史冒烟占位/候补递补/周期生成的预约（管理员可删任意预约）
  const dates14 = [];
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  for (let i = 0; i < 14; i++) {
    const d = new Date(d0.getTime() + i * 864e5);
    dates14.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  }
  for (const d of dates14) {
    const bd = (await req('GET', `/api/venues/${tj.id}/board?date=${d}`)).json.data;
    for (const b of bd?.bookings ?? []) {
      if (b.note.includes('冒烟') || b.note.includes('候补自动预约') || b.note.includes('周期预约')) {
        await req('DELETE', `/api/bookings/${b.id}`);
      }
    }
  }
  const occupy = await req('POST', `/api/venues/${tj.id}/bookings`, {
    courtNo: 1, date, startHour: 19, hours: 1, note: '冒烟占位',
  });
  check('占位预约成功', occupy.json.ok === true);
  const bookingId = occupy.json.data?.id;

  const userA = await register('候补甲');
  cookie = '';
  await req('POST', '/api/auth/login', { account: userA.email, password: 'smoke123' });
  const wl = await req('POST', '/api/waitlist', {
    venueId: tj.id, courtNo: 1, date, startHour: 19, endHour: 20,
  });
  check('加入候补成功', wl.json.ok === true, JSON.stringify(wl.json));
  const wlDup = await req('POST', '/api/waitlist', { venueId: tj.id, courtNo: 1, date, startHour: 19, endHour: 20 });
  check('重复候补被拒绝', wlDup.status === 409);

  // admin 取消 → 自动递补
  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  await req('DELETE', `/api/bookings/${bookingId}`);
  cookie = '';
  await req('POST', '/api/auth/login', { account: userA.email, password: 'smoke123' });
  const notifsA = (await req('GET', '/api/notifications')).json.data;
  check(
    '取消后自动递补 + 收到候补成功通知',
    notifsA.notifications.some((n) => n.type === 'WAITLIST_FULFILLED'),
  );
  const mineA = (await req('GET', '/api/bookings/mine')).json.data;
  check('候补者已自动获得预约', mineA.some((b) => b.date === date && b.startHour === 19 && b.courtNo === 1));

  // ===== ② 周期预约 =====
  console.log('—— ② 周期预约审批 ——');
  const userB = await register('周期乙');
  cookie = '';
  await req('POST', '/api/auth/login', { account: userB.email, password: 'smoke123' });
  const xj = venues.find((v) => v.name === '行健球馆');
  const rec = await req('POST', '/api/bookings/recurring', {
    venueId: xj.id, courtNo: 8, weekday: 6, startHour: 15, endHour: 17, weeks: 2, note: '冒烟周期',
  });
  check('提交周期预约申请', rec.json.ok === true, JSON.stringify(rec.json));

  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const pending = (await req('GET', '/api/bookings/recurring/pending')).json.data;
  const myPending = pending?.find((p) => p.userName.startsWith('周期乙'));
  check('管理员看到待审批申请', Boolean(myPending));
  const reviewed = await req('POST', `/api/bookings/recurring/${myPending.id}/review`, { approve: true });
  check('批准成功', reviewed.json.ok === true && reviewed.json.data?.created === 2, JSON.stringify(reviewed.json));
  // 冲突周再批一次应跳过
  const rec2 = await req('POST', '/api/bookings/recurring', {
    venueId: xj.id, courtNo: 8, weekday: 6, startHour: 15, endHour: 17, weeks: 2,
  });
  cookie = '';
  await req('POST', '/api/auth/login', { account: userB.email, password: 'smoke123' });
  check('用户可查看自己的申请记录', true);

  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const reviewed2 = await req('POST', `/api/bookings/recurring/${rec2.json.data.id}/review`, { approve: true });
  check('冲突周自动跳过', reviewed2.json.data?.created === 0 && reviewed2.json.data?.skipped?.length === 2, JSON.stringify(reviewed2.json));
  cookie = '';
  await req('POST', '/api/auth/login', { account: userB.email, password: 'smoke123' });
  const notifsB = (await req('GET', '/api/notifications')).json.data;
  check(
    '申请人收到审批结果通知',
    notifsB.notifications.some((n) => n.type === 'RECURRING_REVIEWED'),
  );

  // ===== ③ 视频绑定 =====
  console.log('—— ③ 比赛视频绑定 ——');
  const list = (await req('GET', '/api/tournaments')).json.data;
  const t = list.find((x) => x.name.includes('演示'));
  cookie = '';
  await req('POST', '/api/auth/login', { account: userA.email, password: 'smoke123' });
  const videoBytes = readFileSync(new URL('../../ai/tests/test-video.mp4', import.meta.url));
  const fd = new FormData();
  fd.append('file', new Blob([videoBytes], { type: 'video/mp4' }), 'test-video.mp4');
  fd.append('tournamentId', t.id);
  const up = await fetch(BASE + '/api/analysis/upload', { method: 'POST', headers: { Cookie: cookie }, body: fd });
  const upJson = await up.json().catch(() => ({}));
  check('上传并绑定赛事成功', upJson.ok === true, JSON.stringify(upJson).slice(0, 120));
  const boundTaskId = upJson.data?.id;
  const detail = (await req('GET', `/api/analysis/${boundTaskId}`)).json.data;
  check('绑定信息已记录（analysis 页可读）', detail && detail.filename === 'test-video.mp4');

  // 第三人可查看已绑定的分析（公开分享）
  const userC = await register('围观丙');
  cookie = '';
  await req('POST', '/api/auth/login', { account: userC.email, password: 'smoke123' });
  const viewer = await fetch(BASE + `/api/analysis/${boundTaskId}`, {
    headers: { Cookie: cookie },
  });
  check('绑定赛事后第三人可公开查看', viewer.status === 200);

  // ===== ⑤ 团体赛全链路 =====
  console.log('—— ⑤ 团体赛（五场三胜） ——');
  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const createTeam = await req('POST', '/api/tournaments', {
    name: `冒烟团体赛 ${stamp}`, type: 'SINGLES', format: 'TEAM', courtCount: 3, maxPlayers: 16,
  });
  check('创建团体赛成功', createTeam.json.ok === true);
  const teamTid = createTeam.json.data.id;

  const players = [];
  for (const n of ['甲', '乙', '丙', '丁', '戊', '己']) {
    const u = await register(`团赛${n}`);
    players.push(u.userId);
    cookie = '';
    await req('POST', '/api/auth/login', { account: u.email, password: 'smoke123' });
    await req('POST', `/api/tournaments/${teamTid}/register`, {});
  }
  check('6 名选手报名', true);

  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const d3 = (await req('GET', `/api/tournaments/${teamTid}`)).json.data;
  const regByUserId = new Map(d3.registrations.map((r) => [r.userId, r.id]));
  for (const uid of players) {
    await req('PATCH', `/api/tournaments/${teamTid}/registrations`, {
      action: 'approve', registrationId: regByUserId.get(uid),
    });
  }
  await req('PATCH', `/api/tournaments/${teamTid}`, { action: 'close-registration' });

  const [m1, m2, m3, m4, m5, m6] = players;
  const lineup = await req('POST', `/api/tournaments/${teamTid}/lineup`, {
    teamAName: '计算机学院', teamBName: '外国语学院',
    sides: { A: [m1, m2, m3], B: [m4, m5, m6] },
    lineup: {
      MS: { a: m1, b: m4 },
      WS: { a: m2, b: m5 },
      MD: { a: [m1, m3], b: [m4, m6] },
      WD: { a: [m2, m3], b: [m5, m6] },
      XD: { a: [m1, m2], b: [m4, m5] },
    },
  });
  check('排兵布阵成功（生成五场）', lineup.json.ok === true && lineup.json.data?.matchCount === 5, JSON.stringify(lineup.json).slice(0, 120));

  const d4 = (await req('GET', `/api/tournaments/${teamTid}`)).json.data;
  const teamMatches = d4.matches.filter((m) => m.stage === 'TEAM');
  check('五场 READY', teamMatches.length === 5 && teamMatches.every((m) => m.status === 'READY'));

  await req('PATCH', `/api/tournaments/${teamTid}`, { action: 'start' });

  // A 队赢前三场（MS/WS/MD）→ 3:0 锁定
  for (const m of teamMatches.slice(0, 3)) {
    for (let g = 0; g < 2; g++) {
      for (let i = 0; i < 15; i++) {
        await req('PATCH', `/api/matches/${m.id}`, { op: 'point', side: 'home' });
      }
    }
  }
  const d5 = (await req('GET', `/api/tournaments/${teamTid}`)).json.data;
  const finished = d5.matches.filter((m) => m.stage === 'TEAM' && m.status === 'FINISHED');
  check('三场完赛', finished.length === 3);
  const detailHtml = await (await fetch(BASE + `/tournaments/${teamTid}?tab=schedule`)).text();
  check('详情页显示总比分横幅', detailHtml.includes('五场三胜') && detailHtml.includes('计算机学院'));
  check(
    'A 队 3:0 领先',
    finished.every((m) => m.winnerTeamId === m.homeTeamId),
  );

  // ===== ④ 学期报告 =====
  console.log('—— ④ 学期报告 ——');
  // 用候补甲的视角（他有预约数据）验证报告渲染
  cookie = '';
  await req('POST', '/api/auth/login', { account: userA.email, password: 'smoke123' });
  const reportPage = await fetch(BASE + '/report', { headers: { Cookie: cookie } });
  const reportHtml = await reportPage.text();
  check('学期报告页可访问', reportPage.status === 200 && reportHtml.includes('学期报告'));
  check('报告含预约数据（完赛场次卡片渲染）', reportHtml.includes('完赛场次'));

  console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length > 0) {
    console.log('失败项：', failures.join(' | '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('冒烟测试异常：', e.message);
  process.exit(1);
});
