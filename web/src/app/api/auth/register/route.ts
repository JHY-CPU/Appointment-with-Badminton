import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { ok, fail, rejectLargeBody, MAX_JSON_BODY_BYTES, withBodyLimit, readJson } from '@/lib/api';
import { setSessionCookie } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';
import { hashSync } from 'bcryptjs';
import { passwordPolicyError } from '@/lib/password';

async function __POST(req: NextRequest) {
  // 报名季/社团批量注册场景放宽：20/10min per IP
  if (!rateLimit(`register:${clientIp(req)}`, 20, 600000)) {
    return fail('注册过于频繁，请稍后再试', 429);
  }
  const tooLarge = rejectLargeBody(req, MAX_JSON_BODY_BYTES);
  if (tooLarge) return tooLarge;
  const body = await readJson(req) as Record<string, unknown>;
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const name = String(body.name ?? '').trim();
  const studentId = String(body.studentId ?? '').trim() || null;
  const gender = ['MALE', 'FEMALE', 'UNKNOWN'].includes(String(body.gender))
    ? String(body.gender)
    : 'UNKNOWN';

  if (!/^\S+@\S+\.\S+$/.test(email)) return fail('邮箱格式不正确');
  // 按字节而不是字符数限制：bcrypt 只取前 72 字节，中文密码按字符数放行会被悄悄截断
  const passwordError = passwordPolicyError(password);
  if (passwordError) return fail(passwordError);
  if (!name || name.length > 20) return fail('请填写姓名（20 字以内）');
  if (studentId && studentId.length > 32) return fail('学号过长');

  const exists = await db.user.findFirst({
    where: studentId ? { OR: [{ email }, { studentId }] } : { email },
  });
  if (exists) {
    return fail(exists.email === email ? '该邮箱已注册' : '该学号已注册');
  }

  // 管理员由 seed / ADMIN_EMAIL 初始化，注册一律为普通用户，防止空库抢注
  const user = await db.user.create({
    data: {
      email,
      passwordHash: hashSync(password, 10),
      name,
      studentId,
      gender,
      role: 'USER',
    },
  });

  // 新用户 sessionVersion 由数据库默认值 0 起算
  await setSessionCookie(user.id, user.sessionVersion);
  return ok({ id: user.id, name: user.name, role: user.role, studentId: user.studentId }, 201);
}

// 请求体流式上限：超过上限（含没有 Content-Length 的 chunked 请求）统一返回 413
export const POST = withBodyLimit(__POST);
