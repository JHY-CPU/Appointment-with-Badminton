// 冒烟测试 7：好友系统 + 私聊 + 约球卡片分享
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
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

async function register(name) {
  cookie = '';
  const stamp = Date.now() + Math.floor(Math.random() * 1000);
  const email = `s7-${name}-${stamp}@test.cn`;
  const r = await req('POST', '/api/auth/register', {
    email, password: 'smoke123', name: `${name}${String(stamp).slice(-4)}`, studentId: `F${stamp}`,
  });
  return { userId: r.json.data?.id, email, name: `${name}${String(stamp).slice(-4)}` };
}

async function main() {
  console.log(`\n社交模块冒烟测试 → ${BASE}\n`);
  await cleanLegacy();

  const alice = await register('小爱');
  const bob = await register('小波');
  const eve = await register('小伊');

  // ===== 好友申请 =====
  console.log('—— 好友申请 ——');
  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  const search = await req('GET', `/api/friends/search?q=${encodeURIComponent(bob.name.slice(0, 2))}`);
  check(
    '搜索能找到对方',
    search.json.data?.results?.some((u) => u.id === bob.userId && u.relation === 'none'),
  );
  const selfAdd = await req('POST', '/api/friends', { targetUserId: alice.userId });
  check('不能添加自己', selfAdd.status === 400);

  const request = await req('POST', '/api/friends', { targetUserId: bob.userId });
  check('发送好友申请', request.json.ok === true, JSON.stringify(request.json));
  const dupReq = await req('POST', '/api/friends', { targetUserId: bob.userId });
  check('重复申请被拒', dupReq.status === 400);

  cookie = '';
  await req('POST', '/api/auth/login', { account: bob.email, password: 'smoke123' });
  const friendData = (await req('GET', '/api/friends')).json.data;
  const inReq = friendData.requestsIn.find((r) => r.userId === alice.userId);
  check('对方收到申请', Boolean(inReq));

  const notifBob = (await req('GET', '/api/notifications')).json.data;
  check('对方收到好友申请通知', notifBob.notifications.some((n) => n.type === 'FRIEND_REQUEST'));

  // 非好友不能私聊
  const dmBlocked = await req('POST', `/api/chat/${alice.userId}`, { content: 'hi' });
  check('非好友私聊被拒绝（403）', dmBlocked.status === 403);

  // 通过申请
  await req('POST', `/api/friends/requests/${inReq.id}/respond`, { accept: true });
  const friendData2 = (await req('GET', '/api/friends')).json.data;
  check(
    '通过后成为好友',
    friendData2.friends.some((f) => f.userId === alice.userId),
  );
  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  const notifAlice = (await req('GET', '/api/notifications')).json.data;
  check('申请人收到通过通知', notifAlice.notifications.some((n) => n.type === 'FRIEND_ACCEPTED'));

  // ===== 私聊 =====
  console.log('—— 私聊 ——');
  await req('POST', `/api/chat/${bob.userId}`, { content: '今晚打球吗？' });
  await req('POST', `/api/chat/${bob.userId}`, { content: '天健球馆 19 点' });

  cookie = '';
  await req('POST', '/api/auth/login', { account: bob.email, password: 'smoke123' });
  const thread = (await req('GET', `/api/chat/${alice.userId}`)).json.data;
  check('会话消息完整（2 条）', thread.messages.length === 2);
  check('消息视角正确（都来自对方）', thread.messages.every((m) => !m.mine));
  check('读取即标记已读', thread.messages.every((m) => m.read));

  const unreadTotal = (await req('GET', '/api/chat/unread-total')).json.data;
  check('未读总数归零', unreadTotal.total === 0);

  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  await req('POST', `/api/chat/${bob.userId}`, { content: '好，带上球拍' });
  cookie = '';
  await req('POST', '/api/auth/login', { account: bob.email, password: 'smoke123' });
  const notifBob2 = (await req('GET', '/api/notifications')).json.data;
  check('新消息推通知给接收方', notifBob2.notifications.some((n) => n.type === 'DM_NEW'));
  const unreadDm = (await req('GET', '/api/chat/unread-total')).json.data;
  check('接收方未读总数 > 0', unreadDm.total > 0);

  // ===== 约球卡片分享 =====
  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  console.log('—— 约球卡片分享 ——');
  const tomorrow = new Date(Date.now() + 864e5);
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  const meetup = await req('POST', '/api/meetups', {
    date, startHour: 19, endHour: 21, capacity: 4, skillLevel: '不限', note: '社交约球冒烟',
  });
  check('发起约球成功', meetup.json.ok === true);
  const share = await req('POST', `/api/chat/${bob.userId}/share`, { meetupId: meetup.json.data.id });
  check('约球卡片分享成功', share.json.ok === true, JSON.stringify(share.json));
  const thread2 = (await req('GET', `/api/chat/${bob.userId}`)).json.data;
  const cardMsg = thread2.messages.find((m) => m.type === 'meetup');
  check('约球卡片在会话中渲染', Boolean(cardMsg?.meetup));
  check('卡片包含约球详情', cardMsg?.meetup?.date === date && cardMsg?.meetup?.capacity === 4);

  // 陌生人不能分享（未加好友）
  cookie = '';
  await req('POST', '/api/auth/login', { account: eve.email, password: 'smoke123' });
  const eveShare = await req('POST', `/api/chat/${bob.userId}/share`, { meetupId: meetup.json.data.id });
  check('非好友分享被拒（403）', eveShare.status === 403);

  // ===== 删除好友 =====
  console.log('—— 删除好友 ——');
  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  const del = await req('DELETE', `/api/friends/${bob.userId}`);
  check('删除好友成功', del.json.ok === true);
  cookie = '';
  await req('POST', '/api/auth/login', { account: alice.email, password: 'smoke123' });
  const dmAfter = await req('POST', `/api/chat/${bob.userId}`, { content: '还在吗' });
  check('删除好友后私聊被拒绝', dmAfter.status === 403);

  console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length > 0) {
    console.log('失败项：', failures.join(' | '));
    process.exit(1);
  }
}

async function cleanLegacy() {
  // 定向清理历史测试用户（@test.cn）及其全部关联，不影响演示数据
  const testUsers = await p.user.findMany({
    where: { email: { contains: '@test.cn' } },
    select: { id: true },
  });
  const testIds = testUsers.map((u) => u.id);

  // 团体赛清理：仅限测试用户组织的、或冒烟团体赛（避免误删演示赛事）
  const orgTournaments = await p.tournament.findMany({
    where: {
      OR: [
        { organizerId: { in: testIds } },
        { AND: [{ format: 'TEAM' }, { name: { contains: '冒烟团体赛' } }] },
      ],
    },
    select: { id: true },
  });
  for (const t of orgTournaments) {
    await p.analysisTask.updateMany({
      where: { tournamentId: t.id },
      data: { tournamentId: null, matchId: null },
    });
    await p.match.deleteMany({ where: { tournamentId: t.id } });
    await p.team.deleteMany({ where: { tournamentId: t.id } });
    await p.registration.deleteMany({ where: { tournamentId: t.id } });
    await p.tournament.delete({ where: { id: t.id } });
  }

  // 测试用户名下数据
  await p.directMessage.deleteMany({
    where: { OR: [{ sender: { email: { contains: '@test.cn' } } }, { receiver: { email: { contains: '@test.cn' } } }] },
  });
  await p.friendship.deleteMany({
    where: {
      OR: [
        { requester: { email: { contains: '@test.cn' } } },
        { addressee: { email: { contains: '@test.cn' } } },
      ],
    },
  });
  await p.notification.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.reply.deleteMany({ where: { author: { email: { contains: '@test.cn' } } } });
  await p.post.deleteMany({ where: { author: { email: { contains: '@test.cn' } } } });
  await p.analysisTask.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.booking.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.waitlistEntry.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.recurringBooking.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.meetupParticipant.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });
  await p.registration.deleteMany({ where: { user: { email: { contains: '@test.cn' } } } });

  // 测试用户发起的约球
  const myMeetups = await p.meetup.findMany({ where: { hostId: { in: testIds } } });
  for (const m of myMeetups) {
    await p.meetupParticipant.deleteMany({ where: { meetupId: m.id } });
    await p.meetup.delete({ where: { id: m.id } });
  }
  // 含「冒烟」标记的约球（任何用户）
  const smokeMeetups = await p.meetup.findMany({ where: { note: { contains: '冒烟' } } });
  for (const m of smokeMeetups) {
    await p.meetupParticipant.deleteMany({ where: { meetupId: m.id } });
    await p.meetup.delete({ where: { id: m.id } });
  }

  // 测试用户挂在队伍中的（非团体赛的双打组合，如早期冒烟配对）
  const teamsWithTest = await p.team.findMany({
    where: { OR: [{ player1Id: { in: testIds } }, { player2Id: { in: testIds } }] },
    select: { id: true },
  });
  for (const tm of teamsWithTest) {
    await p.match.deleteMany({
      where: { OR: [{ homeTeamId: tm.id }, { awayTeamId: tm.id }] },
    });
    await p.team.delete({ where: { id: tm.id } });
  }

  await p.user.deleteMany({ where: { email: { contains: '@test.cn' } } });
}

main()
  .catch((e) => {
    console.error('冒烟测试异常：', e.message);
    process.exit(1);
  })
  .finally(async () => {
    await cleanLegacy();
    await p.$disconnect();
  });
