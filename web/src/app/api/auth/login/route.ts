import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES } from '@/lib/api';
import { setSessionCookie } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';
import { compareSync } from 'bcryptjs';

export async function POST(req: NextRequest) {
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const account = String(body.account ?? '').trim().toLowerCase();

  // 账号维度锁定（与 IP 无关）：同一账号 5 分钟内最多 10 次尝试，
  // 防攻击者轮换 IP（代理池/机房）对单一账号爆破；命中统一 429。
  if (!rateLimit(`login:acct:${account}`, 10, 300000)) {
    return fail('登录尝试过多，请稍后再试', 429);
  }
  // 双键限流：账号+IP 维度防爆破（20/min），IP 全局维度防单点疯狂尝试（60/min）
  // 校园共享 IP 场景按账号维度隔离，互不干扰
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
  if (!user || !valid) return fail('账号或密码错误', 401);

  // 会话版本随 JWT 一起签发，后续改密/退出所有设备使其失效
  await setSessionCookie(user.id, user.sessionVersion);
  return ok({ id: user.id, name: user.name, role: user.role, studentId: user.studentId });
}
