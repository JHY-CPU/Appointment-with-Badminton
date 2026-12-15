import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { getCurrentUser, setSessionCookie } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { compareSync, hashSync } from 'bcryptjs';
import { passwordPolicyError } from '@/lib/password';

/** 修改当前登录用户的密码（需校验原密码） */
async function __POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;

  // 账号维度限流防爆破：10 分钟内最多 5 次尝试
  if (!rateLimit(`pwd:${user.id}`, 5, 10 * 60 * 1000)) {
    return fail('密码修改尝试过于频繁，请稍后再试', 429);
  }

  const body = await readJson(req) as Record<string, unknown>;
  const oldPassword = String(body.oldPassword ?? '');
  const newPassword = String(body.newPassword ?? '');

  // 按字节而不是字符数限制：bcrypt 只取前 72 字节，中文密码按字符数放行会被悄悄截断
  const passwordError = passwordPolicyError(newPassword);
  if (passwordError) return fail(passwordError);
  if (newPassword === oldPassword) return fail('新密码不能与原密码相同');
  if (!compareSync(oldPassword, user.passwordHash)) return fail('原密码不正确', 400);

  // 改密同时把会话版本 +1：当前设备用新版本重新签发 Cookie 保持登录；
  // 其它设备持有的旧 JWT（sv 落后）在 getCurrentUser 校验时立即失效（全端下线依赖 sessionVersion）
  const updated = await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: hashSync(newPassword, 10),
      sessionVersion: { increment: 1 },
    },
    select: { sessionVersion: true },
  });

  await setSessionCookie(user.id, updated.sessionVersion);

  return ok({ updated: true });
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
