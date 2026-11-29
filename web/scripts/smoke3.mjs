// 冒烟测试 3：场地预约 + 讨论区 + 积分榜 + 二期视频分析全链路
// 注意：开头用 Prisma 清理历史测试预约（跨轮幂等）——须从 web/ 目录运行
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const { readFileSync } = await import('node:fs');
const { PrismaClient } = await import('@prisma/client');
const p = new PrismaClient();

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

async function req(method, path, body, extraHeaders = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('session=')) cookie = c.split(';')[0];
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const pad = (n) => String(n).padStart(2, '0');

function bookableDateTime() {
  // 返回 {date, hour}：优先今天当前小时+1（限 7..20），否则明天 19 点
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fmt = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  const hour = now.getHours() + 1;
  if (hour >= 7 && hour <= 20) return { date: fmt(d), hour };
  const tomorrow = new Date(d.getTime() + 24 * 3600 * 1000);
  return { date: fmt(tomorrow), hour: 19 };
}

async function main() {
  console.log(`\n新功能冒烟测试 → ${BASE}\n`);
  // 跨轮幂等清理：删除测试用户与 admin 的全部历史预约（开发环境均为测试产物）
  await p.waitlistEntry.deleteMany({});
  await p.recurringBooking.deleteMany({});
  await p.booking.deleteMany({
    where: {
      OR: [
        { user: { email: { contains: '@test.cn' } } },
        { user: { email: 'admin@demo.cn' } },
        { note: { contains: '冒烟' } },
        { note: { contains: '候补自动预约' } },
        { note: { contains: '周期预约' } },
      ],
    },
  });
  await p.$disconnect();

  // ===== 场地预约 =====
  console.log('—— 场地预约 ——');
  const venues = await req('GET', '/api/venues');
  check('两个场馆就绪', venues.json.data?.length === 2);
  const tj = venues.json.data?.find((v) => v.name === '天健球馆');
  const xj = venues.json.data?.find((v) => v.name === '行健球馆');
  check('天健 3 片 / 行健 8 片', tj?.courtCount === 3 && xj?.courtCount === 8);

  const { date, hour } = bookableDateTime();
  const board = await req('GET', `/api/venues/${tj.id}/board?date=${date}`);
  check('看板公开可访问（免登录）', board.json.ok === true, `(未带登录态)`);
  check('看板含 14 个时段', board.json.data?.hours?.length === 15);

  // 登录 admin 预约
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const book1 = await req('POST', `/api/venues/${tj.id}/bookings`, {
    courtNo: 1, date, startHour: hour, hours: 2, note: '冒烟测试',
  });
  check('预约 2 小时成功', book1.json.ok === true, JSON.stringify(book1.json));

  const board2 = await req('GET', `/api/venues/${tj.id}/board?date=${date}`);
  const slot = board2.json.data?.bookings?.find((b) => b.courtNo === 1 && b.startHour === hour);
  check('看板透明显示预约人', slot?.userName === '系统管理员');

  // 冲突预约（部分重叠 1 小时）
  const conflict = await req('POST', `/api/venues/${tj.id}/bookings`, {
    courtNo: 1, date, startHour: hour + 1, hours: 1,
  });
  check('重叠时段被拒绝（409）', conflict.status === 409, JSON.stringify(conflict.json));

  // 每日上限：admin 已约 2h，再约 2h 达到 4h，第三笔 1h 应拒绝
  await req('POST', `/api/venues/${tj.id}/bookings`, { courtNo: 3, date, startHour: hour, hours: 2 });
  const overLimit = await req('POST', `/api/venues/${tj.id}/bookings`, {
    courtNo: 3, date, startHour: hour + 2, hours: 1,
  });
  check('每人每天 4 小时上限生效', overLimit.status === 409, JSON.stringify(overLimit.json));

  // 我的预约 + 取消
  const mine = await req('GET', '/api/bookings/mine');
  check('我的预约列表', mine.json.data?.length >= 2);
  const toCancel = mine.json.data?.find((b) => b.date === date && b.courtNo === 1);
  const del = await req('DELETE', `/api/bookings/${toCancel.id}`);
  check('取消预约成功', del.json.ok === true);

  // ===== 讨论区 =====
  console.log('—— 讨论区 ——');
  cookie = '';
  const stamp = Date.now();
  await req('POST', '/api/auth/register', {
    email: `smoke3-${stamp}@test.cn`, password: 'smoke123', name: '冒烟球友', studentId: `S3${stamp}`,
  });
  const list0 = await req('GET', '/api/forum/posts');
  check('演示帖子存在', (list0.json.data?.length ?? 0) >= 2);

  const post = await req('POST', '/api/forum/posts', {
    title: '冒烟测试帖：周末有人约球吗', category: '约球', content: '测试内容，会被删除。',
  });
  check('发帖成功', post.json.ok === true);
  const reply = await req('POST', `/api/forum/posts/${post.json.data.id}/replies`, { content: '我报名！' });
  check('回帖成功', reply.json.ok === true);
  const detail = await req('GET', `/api/forum/posts/${post.json.data.id}`);
  check('回帖计数正确', detail.json.data?.replyCount === 1 && detail.json.data?.replies?.length === 1);
  const delReply = await req('DELETE', `/api/forum/replies/${reply.json.data.id}`);
  check('删除回帖成功', delReply.json.ok === true);
  const delPost = await req('DELETE', `/api/forum/posts/${post.json.data.id}`);
  check('删除帖子成功', delPost.json.ok === true);

  // ===== 二期视频分析全链路 =====
  console.log('—— 视频分析（二期） ——');
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });

  const videoBytes = readFileSync(new URL('../../ai/tests/test-video.mp4', import.meta.url));
  const fd = new FormData();
  fd.append('file', new Blob([videoBytes], { type: 'video/mp4' }), 'test-video.mp4');
  const up = await fetch(BASE + '/api/analysis/upload', {
    method: 'POST',
    headers: cookie ? { Cookie: cookie } : {},
    body: fd,
  });
  const upJson = await up.json().catch(() => ({}));
  check('上传成功并触发调度', upJson.ok === true && upJson.data?.dispatched === true, JSON.stringify(upJson).slice(0, 160));

  const taskId = upJson.data?.id;
  let result = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await req('GET', `/api/analysis/${taskId}`);
    if (st.json.data?.status === 'DONE' || st.json.data?.status === 'FAILED') {
      result = st.json.data;
      break;
    }
  }
  check('分析完成（120s 内）', result?.status === 'DONE', `最终状态: ${result?.status} ${result?.error ?? ''}`);
  check(
    '回合检测数量合理（合成视频含 3 回合，±1 容差）',
    result?.result?.rallyCount >= 2 && result?.result?.rallyCount <= 4,
    `实际 ${result?.result?.rallyCount}`,
  );
  check('击球次数 > 0', (result?.result?.totalHits ?? 0) > 0);
  check('集锦已生成', Boolean(result?.result?.highlight));

  const hl = await fetch(BASE + `/api/media/${taskId}/highlight.mp4`, { headers: { Cookie: cookie } });
  check('集锦视频可播放（媒体流 200）', hl.status === 200 && (hl.headers.get('content-type') ?? '').includes('video'));
  // S1 媒体鉴权：未登录访问无标记任务的原件被拒（有 cookie 的所有者正常）
  const noAuth = await fetch(BASE + `/api/media/${taskId}/highlight.mp4`);
  check(
    '媒体路由未登录被拒（S1）',
    noAuth.status === 401,
    `实际 ${noAuth.status}`,
  );

  // ===== 积分榜页面 =====
  console.log('—— 积分榜 ——');
  const lb = await fetch(BASE + '/leaderboard');
  const lbHtml = await lb.text();
  check('积分榜页面可访问', lb.status === 200 && lbHtml.includes('积分榜'));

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
