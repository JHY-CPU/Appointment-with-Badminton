import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail } from '@/lib/api';
import { setSessionCookie } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';
import { compareSync } from 'bcryptjs';

export async function POST(req: NextRequest) {
  // 双键限流：账号+IP 维度防爆破（10/min），IP 全局维度防单点疯狂尝试（60/min）
  // 校园共享 IP 场景按账号维度隔离，互不干扰
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const account = String(body.account ?? '').trim().toLowerCase();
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

  await setSessionCookie(user.id);
  return ok({ id: user.id, name: user.name, role: user.role, studentId: user.studentId });
}
