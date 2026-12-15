import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { setSessionCookie } from '@/lib/auth';
import { rateLimit, rateLimitCount, rateLimitReset, clientIp } from '@/lib/ratelimit';
import { compareSync } from 'bcryptjs';

/** 同一账号的失败次数统计窗口 */
const FAIL_WINDOW_MS = 5 * 60 * 1000;
/** 窗口内失败这么多次之后，再失败的响应开始变慢 */
const SLOW_AFTER_FAILURES = 3;
const MAX_DELAY_MS = 5000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function __POST(req: NextRequest) {
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = await readJson(req) as Record<string, unknown>;
  const account = String(body.account ?? '').trim().toLowerCase();

  // IP 维度限流（与密码对错无关，先挡住单点疯狂尝试）：
  // 账号+IP 20/min、IP 全局 60/min；校园共享 IP 场景按账号维度隔离，互不干扰
  if (!rateLimit(`login:acct:${clientIp(req)}:${account}`, 20, 60000)) {
    return fail('该账号登录尝试过于频繁，请稍后再试', 429);
  }
  if (!rateLimit(`login:ip:${clientIp(req)}`, 60, 60000)) {
    return fail('当前网络登录过于频繁，请稍后再试', 429);
  }

  const password = String(body.password ?? '');
  if (!account || !password) return fail('请输入账号和密码');

  const user = await db.user.findFirst({
    where: { OR: [{ email: account }, { studentId: account }] },
  });
  // 用户不存在时也执行一次比较，避免时序侧信道
  const hash = user?.passwordHash ?? '$2a$10$C6UzMDM.H6dfI/f/IKcEeO7ZBkU3fKbcbAoIfGoKCLnVwYDoKHi6a';
  const valid = compareSync(password, hash);
  if (!user || !valid) {
    // 失败计数放在验密之后。以前是先查账号维度的计数再验密码：
    // 任何人只要知道某位同学的学号，连发 10 次错误请求就能把对方锁在门外。
    // 现在账号维度的计数只用来给「近期反复失败」的请求加延迟、拖慢脚本爆破；
    // 密码正确的登录永远直接放行，不会被别人锁死。
    const key = `login:fail:${account}`;
    const failures = rateLimitCount(key, FAIL_WINDOW_MS);
    rateLimit(key, 1000, FAIL_WINDOW_MS);
    const delayMs = Math.min(Math.max(failures + 1 - SLOW_AFTER_FAILURES, 0) * 1000, MAX_DELAY_MS);
    if (delayMs > 0) await sleep(delayMs);
    return fail('账号或密码错误', 401);
  }

  rateLimitReset(`login:fail:${account}`);

  // 会话版本随 JWT 一起签发，后续改密/退出所有设备使其失效
  await setSessionCookie(user.id, user.sessionVersion);
  return ok({ id: user.id, name: user.name, role: user.role, studentId: user.studentId });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
