import { randomInt } from 'node:crypto';
import { hashSync } from 'bcryptjs';
import { ok, fail } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/ratelimit';

type Params = { params: Promise<{ id: string }> };

/** 临时口令字母表：去掉容易看错的 0/O、1/I/l */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 生成形如 XXXX-XXXX 的临时口令 */
function tempPassword(): string {
  const chars = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

/**
 * 管理员为用户重置密码（忘记密码时的唯一找回途径：本应用没有邮件服务）。
 * 生成一次性临时口令并只返回这一次，由管理员当面或口头告知；
 * 同时把会话版本 +1，该用户所有设备上的旧登录态立即失效。
 */
export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const admin = await getCurrentUser();
  if (!admin) return fail('请先登录', 401);
  if (admin.role !== 'ADMIN') return fail('仅管理员可操作', 403);
  if (!rateLimit(`admin:reset:${admin.id}`, 10, 60 * 1000)) {
    return fail('操作过于频繁，请稍后再试', 429);
  }

  const target = await db.user.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!target) return fail('用户不存在', 404);

  const password = tempPassword();
  await db.user.update({
    where: { id },
    data: { passwordHash: hashSync(password, 10), sessionVersion: { increment: 1 } },
  });
  return ok({ name: target.name, password });
}
