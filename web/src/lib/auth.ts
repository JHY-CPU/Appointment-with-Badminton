import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import type { User } from '@prisma/client';
import { db } from './db';

const COOKIE_NAME = 'session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

/**
 * 会话 Cookie 的 Secure 属性（配置化，兼容 HTTP 内网部署）。
 * 优先级：
 * 1. COOKIE_SECURE === 'true' / 'false'：部署者显式指定，优先级最高
 *    （HTTP 内网部署必须设 COOKIE_SECURE=false，否则浏览器不会在 HTTP 下回传 Secure Cookie，登录态失效）；
 * 2. WEB_BASE_URL 以 https:// 开头：按实际访问入口推断；
 * 3. NODE_ENV === 'production'：兜底默认（生产默认安全）。
 */
function cookieSecure(): boolean {
  const explicit = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  const baseUrl = process.env.WEB_BASE_URL?.trim();
  if (baseUrl) return baseUrl.toLowerCase().startsWith('https://');
  return process.env.NODE_ENV === 'production';
}

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  // 生产环境缺省即快速失败，杜绝弱密钥上线（开发环境回退到固定值便于本地调试）
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('生产环境必须配置 SESSION_SECRET 环境变量（openssl rand -hex 32）');
  }
  return new TextEncoder().encode(secret ?? 'dev-secret-do-not-use-in-prod');
}

/** 读取用户当前会话版本；用户不存在或查库失败时按 0 容错（不阻断登录流程） */
async function currentSessionVersion(userId: string): Promise<number> {
  try {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { sessionVersion: true },
    });
    return user?.sessionVersion ?? 0;
  } catch {
    return 0;
  }
}

/**
 * 签发并写入会话 Cookie（仅在 Route Handler / Server Action 中调用）。
 * JWT 携带 uid + sv（会话版本）；getCurrentUser 会校验 sv 与库中 User.sessionVersion 一致，
 * 因此改密 / 退出所有设备只需把库中版本 +1，所有旧 token 立即失效。
 * @param sessionVersion 会话版本；不传时查库取当前值（容错）
 */
export async function setSessionCookie(userId: string, sessionVersion?: number): Promise<void> {
  const sv = sessionVersion ?? (await currentSessionVersion(userId));
  const token = await new SignJWT({ uid: userId, sv })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secretKey());
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_SECONDS,
    secure: cookieSecure(),
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(COOKIE_NAME);
}

/**
 * 校验会话 JWT，返回 uid 与 sv。
 * 旧 token 无 sv claim 时按 0 兼容（sessionVersion 从 0 起，未触发吊销的存量登录不会被误踢）。
 */
async function readSession(): Promise<{ uid: string; sv: number } | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.uid !== 'string') return null;
    const sv =
      typeof payload.sv === 'number' && Number.isInteger(payload.sv) && payload.sv >= 0
        ? payload.sv
        : 0;
    return { uid: payload.uid, sv };
  } catch {
    return null;
  }
}

/**
 * 只读取 token 中的 uid，不做会话版本校验。
 * 鉴权请用 getCurrentUser（它校验 sessionVersion，被吊销的旧会话返回 null）；
 * 本函数仅供确实只需要 uid 的轻量场景，当前代码库无外部调用。
 */
export async function getSessionUserId(): Promise<string | null> {
  return (await readSession())?.uid ?? null;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = await readSession();
  if (!session) return null;
  const user = await db.user.findUnique({ where: { id: session.uid } });
  if (!user) return null;
  // 会话版本不一致：该 JWT 已被改密 / 「退出所有设备」吊销，立即视为未登录
  if (user.sessionVersion !== session.sv) return null;
  return user;
}

/**
 * 会话版本 +1（改密 / 退出所有设备时调用），返回新版本。
 * 旧 JWT 的 sv 落后于库中版本，getCurrentUser 将判定为无效会话。
 */
export async function bumpSessionVersion(userId: string): Promise<number> {
  const user = await db.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return user.sessionVersion;
}
