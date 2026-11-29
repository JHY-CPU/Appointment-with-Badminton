// 制造演示状态：开赛后让两场比赛同时进行中（供比分墙展示）
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
let cookie = '';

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

async function main() {
  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const list = await req('GET', '/api/tournaments');
  const t = (list.json.data ?? []).find((x) => x.name.includes('演示'));
  if (!t) throw new Error('演示赛事不存在');

  let d = await req('GET', `/api/tournaments/${t.id}`);
  for (const r of d.json.data.registrations.filter((r) => r.status === 'PENDING')) {
    await req('PATCH', `/api/tournaments/${t.id}/registrations`, {
      action: 'approve',
      registrationId: r.id,
    });
  }
  if (d.json.data.tournament.status === 'REGISTRATION') {
    await req('PATCH', `/api/tournaments/${t.id}`, { action: 'close-registration' });
    await req('POST', `/api/tournaments/${t.id}/generate`);
  }
  if (['SCHEDULED', 'GROUPING', 'REGISTRATION'].includes(d.json.data.tournament.status)) {
    const s = await req('GET', `/api/tournaments/${t.id}`);
    if (s.json.data.tournament.status === 'SCHEDULED') {
      await req('PATCH', `/api/tournaments/${t.id}`, { action: 'start' });
    }
  }

  d = await req('GET', `/api/tournaments/${t.id}`);
  const ready = d.json.data.matches.filter((m) => m.status === 'READY').slice(0, 2);
  if (ready.length === 0) {
    console.log('没有 READY 场次可演示（可能已在进行中）');
    return;
  }

  // 第一场打到 9-6（已过间歇点），第二场打到 4-2
  async function score(id, seq) {
    for (const side of seq) {
      const r = await req('PATCH', `/api/matches/${id}`, { op: 'point', side });
      if (!r.json.ok) return; // 已结束等情况直接停止
    }
  }
  await score(ready[0].id, Array(9).fill('home').concat(Array(6).fill('away')));
  if (ready[1]) await score(ready[1].id, Array(4).fill('home').concat(Array(2).fill('away')));

  console.log('✅ 演示状态就绪：两场比赛进行中，打开 /tournaments/' + t.id + '/live 查看');
}

main().catch((e) => {
  console.error('失败：', e.message);
  process.exit(1);
});
