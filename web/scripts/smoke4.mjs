// 冒烟测试 4：约球 + 通知 + 个人主页 + 导出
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

async function req(method, path, body, useCookie = true) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(useCookie && cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('session=')) cookie = c.split(';')[0];
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function main() {
  console.log(`\n新功能冒烟测试 4 → ${BASE}\n`);

  // ===== 约球 =====
  console.log('—— 约球 ——');
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const venues = await req('GET', '/api/venues');
  const tj = venues.json.data?.find((v) => v.name === '天健球馆');

  // 明天 19:00-21:00 的约球
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;

  const create = await req('POST', '/api/meetups', {
    date, startHour: 19, endHour: 21, capacity: 2, skillLevel: '新手',
    venueId: tj.id, courtNo: 2, note: '冒烟约球',
  });
  check('发起约球成功', create.json.ok === true, JSON.stringify(create.json));
  const meetupId = create.json.data?.id;

  const detail = await req('GET', `/api/meetups/${meetupId}`);
  check('发起人自动成为参与者', detail.json.data?.participants?.length === 1);
  check('详情含场地预约状态', 'booking' in (detail.json.data ?? {}));

  // 新用户加入 → 满员
  cookie = '';
  const stamp = Date.now();
  const reg = await req('POST', '/api/auth/register', {
    email: `smoke4-${stamp}@test.cn`, password: 'smoke123', name: '冒烟球友乙', studentId: `S4${stamp}`,
  });
  check('新用户注册', reg.json.ok === true);
  const join = await req('POST', `/api/meetups/${meetupId}/join`);
  check('一键加入成功', join.json.ok === true && join.json.data?.full === true, JSON.stringify(join.json));
  const joinAgain = await req('POST', `/api/meetups/${meetupId}/join`);
  check('重复加入被拒绝', joinAgain.status === 400);

  // 发起人收到通知
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const notifs = await req('GET', '/api/notifications');
  check(
    '发起人收到「有人加入约球」通知',
    notifs.json.data?.notifications?.some((n) => n.type === 'MEETUP_JOINED'),
  );
  check('通知列表含未读计数', typeof notifs.json.data?.unread === 'number');

  // ===== 报名审核通知 =====
  console.log('—— 报名审核通知 ——');
  const list = await req('GET', '/api/tournaments');
  const t = (list.json.data ?? []).find((x) => x.name.includes('演示'));
  cookie = '';
  await req('POST', '/api/auth/login', { account: `smoke4-${stamp}@test.cn`, password: 'smoke123' });
  const signup = await req('POST', `/api/tournaments/${t.id}/register`, {});
  check('新用户报名成功', signup.json.ok === true, JSON.stringify(signup.json));

  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  // 直接使用报名接口返回的 id（避免历史运行留下同名报名干扰）
  await req('PATCH', `/api/tournaments/${t.id}/registrations`, {
    action: 'approve', registrationId: signup.json.data.id,
  });

  cookie = '';
  await req('POST', '/api/auth/login', { account: `smoke4-${stamp}@test.cn`, password: 'smoke123' });
  const myNotifs = await req('GET', '/api/notifications');
  check(
    '报名通过通知已送达',
    myNotifs.json.data?.notifications?.some((n) => n.type === 'REG_REVIEWED'),
  );

  // 论坛回复通知
  const myPost = await req('POST', '/api/forum/posts', {
    title: '通知测试帖', category: '闲聊', content: '测试回复通知',
  });
  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  await req('POST', `/api/forum/posts/${myPost.json.data.id}/replies`, { content: '冒烟回复' });
  cookie = '';
  await req('POST', '/api/auth/login', { account: `smoke4-${stamp}@test.cn`, password: 'smoke123' });
  const notifAfterReply = await req('GET', '/api/notifications');
  check(
    '帖子回复通知已送达',
    notifAfterReply.json.data?.notifications?.some((n) => n.type === 'POST_REPLIED'),
  );

  // 全部已读
  const readAll = await req('POST', '/api/notifications/read-all');
  check('全部已读', readAll.json.ok === true && readAll.json.data?.updated > 0);
  const unreadAfter = await req('GET', '/api/notifications');
  check('未读数归零', unreadAfter.json.data?.unread === 0);

  // ===== 个人主页 =====
  console.log('—— 个人主页 ——');
  const me = await req('GET', '/api/auth/me');
  const myId = me.json.data?.user?.id;
  const profile = await fetch(BASE + `/users/${myId}`);
  const profileHtml = await profile.text();
  check('个人主页可访问', profile.status === 200);
  check('主页显示战绩卡', profileHtml.includes('胜场') && profileHtml.includes('比赛历史'));

  // ===== 导出 =====
  console.log('—— 数据导出 ——');
  cookie = '';
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const exp = await fetch(BASE + `/api/tournaments/${t.id}/export`, { headers: { Cookie: cookie } });
  check(
    '成绩册导出（xlsx）',
    exp.status === 200 && (exp.headers.get('content-type') ?? '').includes('spreadsheet'),
    `status ${exp.status}`,
  );
  const bookingExp = await fetch(BASE + '/api/bookings/export', { headers: { Cookie: cookie } });
  check('预约记录导出（admin）', bookingExp.status === 200);

  cookie = '';
  await req('POST', '/api/auth/login', { account: `smoke4-${stamp}@test.cn`, password: 'smoke123' });
  const bookingExpDenied = await fetch(BASE + '/api/bookings/export', { headers: { Cookie: cookie } });
  check('预约记录导出（非 admin 被拒）', bookingExpDenied.status === 403);

  // 抽签仪式页（未生成抽签时的降级提示）
  const drawPage = await fetch(BASE + `/tournaments/${t.id}/draw`);
  check('抽签仪式页可访问', drawPage.status === 200);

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
