// 端到端冒烟测试 2：小组赛全部打完 → 生成淘汰赛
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
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('session=')) cookie = c.split(';')[0];
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function main() {
  console.log(`\n淘汰赛链路测试 → ${BASE}\n`);

  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });
  const list = await req('GET', '/api/tournaments');
  const t = (list.json.data ?? []).find((x) => x.name.includes('演示'));

  // 审核 + 编排 + 开赛
  let d = await req('GET', `/api/tournaments/${t.id}`);
  for (const r of d.json.data.registrations.filter((r) => r.status === 'PENDING')) {
    await req('PATCH', `/api/tournaments/${t.id}/registrations`, {
      action: 'approve',
      registrationId: r.id,
    });
  }
  await req('PATCH', `/api/tournaments/${t.id}`, { action: 'close-registration' });
  const gen = await req('POST', `/api/tournaments/${t.id}/generate`);
  check('小组赛程生成', gen.json.ok === true);
  await req('PATCH', `/api/tournaments/${t.id}`, { action: 'start' });

  // 每场小组赛都打完：两组比分交替到 14-14，最后 home 连得 2 分 → 16-14 / 全部 home 胜
  d = await req('GET', `/api/tournaments/${t.id}`);
  const groupMatches = d.json.data.matches.filter((m) => m.stage === 'GROUP');
  check('12 场小组赛', groupMatches.length === 12);
  for (const m of groupMatches) {
    const seq = ['away', 'home'];
    // 14-14（28 分交替），再 home 2 分 → 16-14
    for (let i = 0; i < 28; i++) {
      const r = await req('PATCH', `/api/matches/${m.id}`, {
        op: 'point',
        side: seq[i % 2],
      });
      if (!r.json.ok) throw new Error(`记分失败: ${r.json.error}`);
    }
    for (let i = 0; i < 2; i++) {
      const r = await req('PATCH', `/api/matches/${m.id}`, { op: 'point', side: 'home' });
      if (!r.json.ok) throw new Error(`记分失败: ${r.json.error}`);
    }
    // 第二局速胜 15-0
    for (let i = 0; i < 15; i++) {
      await req('PATCH', `/api/matches/${m.id}`, { op: 'point', side: 'home' });
    }
  }
  d = await req('GET', `/api/tournaments/${t.id}`);
  const finished = d.json.data.matches.filter((m) => m.status === 'FINISHED');
  check('12 场全部完赛', finished.length === 12, `实际 ${finished.length}`);
  check('16-14 平分制胜比分被规则接受', finished.every((m) => m.score.games[0]?.a === 16));

  // 生成淘汰赛
  const ko = await req('POST', `/api/tournaments/${t.id}/generate-knockout`);
  check('淘汰赛生成成功', ko.json.ok === true, JSON.stringify(ko.json));
  check('8 强淘汰赛共 7 场（4+2+1）', ko.json.data?.matchCount === 7, `实际 ${ko.json.data?.matchCount}`);

  d = await req('GET', `/api/tournaments/${t.id}`);
  const koMatches = d.json.data.matches.filter((m) => m.stage === 'KNOCKOUT');
  const koRounds = [...new Set(koMatches.map((m) => m.round))].sort((a, b) => a - b);
  check('淘汰赛 3 轮（1/4决赛→半决赛→决赛）', koRounds.length === 3);
  const koReady = koMatches.filter((m) => m.status === 'READY');
  check('首轮 4 场就绪', koReady.length === 4, `实际 ${koReady.filter((m) => m.round === koRounds[0]).length}`);
  check('首轮双方已确定', koReady.every((m) => m.homeTeamId && m.awayTeamId));
  check('后续轮 PENDING 等待前序', koMatches.filter((m) => m.round > koRounds[0]).every((m) => m.status === 'PENDING'));
  check('晋级接线完整（nextMatchId）', koMatches.filter((m) => m.round < koRounds.at(-1)).every((m) => m.nextMatchId));

  // 胜一场 → 胜者自动晋级半决赛
  const qf = koMatches.find((m) => m.round === koRounds[0] && m.status === 'READY');
  for (let i = 0; i < 15; i++) await req('PATCH', `/api/matches/${qf.id}`, { op: 'point', side: 'home' });
  for (let i = 0; i < 15; i++) await req('PATCH', `/api/matches/${qf.id}`, { op: 'point', side: 'home' });
  const afterWin = await req('GET', `/api/tournaments/${t.id}`);
  const qfAfter = afterWin.json.data.matches.find((m) => m.id === qf.id);
  check('1/4 决赛完赛', qfAfter.status === 'FINISHED');
  const sf = afterWin.json.data.matches.find((m) => m.id === qfAfter.nextMatchId);
  check(
    '胜者自动晋级半决赛对应槽位',
    sf.homeTeamId === qfAfter.winnerTeamId || sf.awayTeamId === qfAfter.winnerTeamId,
    `半决赛状态 ${sf.status}`,
  );
  check(
    '另一场 1/4 未打 → 半决赛保持 PENDING',
    sf.status === 'PENDING',
    `实际 ${sf.status}`,
  );

  // 打完另一场 1/4 决赛 → 半决赛双方齐 → READY
  const qf2 = koMatches.find(
    (m) => m.round === koRounds[0] && m.status === 'READY' && m.id !== qf.id,
  );
  for (let i = 0; i < 15; i++) await req('PATCH', `/api/matches/${qf2.id}`, { op: 'point', side: 'away' });
  for (let i = 0; i < 15; i++) await req('PATCH', `/api/matches/${qf2.id}`, { op: 'point', side: 'away' });
  const afterWin2 = await req('GET', `/api/tournaments/${t.id}`);
  const sf2 = afterWin2.json.data.matches.find((m) => m.id === sf.id);
  check('两场 1/4 打完 → 半决赛 READY', sf2.status === 'READY', `实际 ${sf2.status}`);

  // 比分墙含淘汰赛
  const live = await req('GET', `/api/tournaments/${t.id}/live`);
  check('比分墙返回淘汰赛数据', live.json.data.knockout.length >= 7);

  console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length > 0) {
    console.log('失败项：', failures.join(' | '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('淘汰赛测试异常：', e.message);
  process.exit(1);
});
