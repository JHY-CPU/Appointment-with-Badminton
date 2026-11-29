// 冒烟测试 5：三期洞察全链路（分析 → 场地标定 → 热图/步法/姿态）
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const { readFileSync } = await import('node:fs');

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

async function waitForTerminal(taskId, timeoutMs = 180000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await req('GET', `/api/analysis/${taskId}`);
    if (['DONE', 'FAILED'].includes(st.json.data?.status)) return st.json.data;
  }
  return null;
}

async function main() {
  console.log(`\n三期洞察 E2E → ${BASE}\n`);

  await req('POST', '/api/auth/login', { account: 'admin@demo.cn', password: 'admin123' });

  // 1. 上传 + 基础分析
  const videoBytes = readFileSync(new URL('../../ai/tests/test-video.mp4', import.meta.url));
  const fd = new FormData();
  fd.append('file', new Blob([videoBytes], { type: 'video/mp4' }), 'test-video.mp4');
  const up = await fetch(BASE + '/api/analysis/upload', {
    method: 'POST',
    headers: cookie ? { Cookie: cookie } : {},
    body: fd,
  });
  const upJson = await up.json().catch(() => ({}));
  check('上传并触发分析', upJson.ok === true && upJson.data?.dispatched === true);
  const taskId = upJson.data?.id;

  const base = await waitForTerminal(taskId);
  check('基础分析完成', base?.status === 'DONE', `状态 ${base?.status} ${base?.error ?? ''}`);
  check('轨迹与首帧就绪（回合数 > 0）', (base?.result?.rallyCount ?? 0) > 0);

  // 2. 场地标定（测试视频场地矩形四角：80,60 / 1200,60 / 1200,660 / 80,660）
  const calib = await req('POST', `/api/analysis/${taskId}/calibrate`, {
    points: [
      [80, 60],
      [1200, 60],
      [1200, 660],
      [80, 660],
    ],
  });
  check('标定提交成功', calib.json.ok === true && calib.json.data?.dispatched === true, JSON.stringify(calib.json));

  const insights = await waitForTerminal(taskId);
  check('洞察分析完成', insights?.status === 'DONE', `状态 ${insights?.status} ${insights?.error ?? ''}`);
  if (insights?.status !== 'DONE') {
    console.log(`\n结果：${passed} 通过，${failures.length + 1} 失败（洞察未完成，终止后续断言）`);
    process.exit(1);
  }

  const r = insights.result ?? {};
  check('落点热图已生成', r.heatmap?.available === true, JSON.stringify(r.heatmap).slice(0, 120));
  check('热图样本数合理（轨迹 3 回合 ≈ 500+ 点）', (r.heatmap?.samples ?? 0) > 100, `实际 ${r.heatmap?.samples}`);
  check(
    '区域统计和为 100%',
    (r.heatmap?.nearNetPct ?? 0) + (r.heatmap?.midPct ?? 0) + (r.heatmap?.baselinePct ?? 0) === 100,
  );
  check('步法覆盖已生成（测试视频含模拟选手）', r.footwork?.available === true, JSON.stringify(r.footwork).slice(0, 120));
  check('九宫格区域统计完整', Object.keys(r.footwork?.zones ?? {}).length === 9);
  check('姿态分析可用（mediapipe）', r.pose?.available === true, JSON.stringify(r.pose).slice(0, 120));
  // 合成视频的“选手”是矩形块，mediapipe 不识别为真人 → 快照数不作为断言（真实视频才有）
  check('姿态结果结构完整', Array.isArray(r.pose?.snapshots));

  // 3. 媒体可访问
  const hm = await fetch(BASE + `/api/media/${taskId}/heatmap.png`, { headers: cookie ? { Cookie: cookie } : {} });
  check('热图 PNG 可访问', hm.status === 200 && (hm.headers.get('content-type') ?? '').includes('image'));
  const fw = await fetch(BASE + `/api/media/${taskId}/footwork.png`, { headers: cookie ? { Cookie: cookie } : {} });
  check('步法 PNG 可访问', fw.status === 200);
  const poseImg = r.pose?.snapshots?.[0]?.image;
  if (poseImg) {
    const ps = await fetch(BASE + `/api/media/${taskId}/${poseImg}`, { headers: cookie ? { Cookie: cookie } : {} });
    check('姿态快照可访问', ps.status === 200);
  }

  // 4. 非法标定被拒
  const bad = await req('POST', `/api/analysis/${taskId}/calibrate`, { points: [[1, 2]] });
  check('非法标定点被拒绝', bad.status === 400);

  console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
  if (failures.length > 0) {
    console.log('失败项：', failures.join(' | '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('三期 E2E 异常：', e.message);
  process.exit(1);
});
