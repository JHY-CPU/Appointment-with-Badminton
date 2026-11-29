import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import type { User } from '@prisma/client';
import { db } from './db';

const COOKIE_NAME = 'session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  // 生产环境缺省即快速失败，杜绝弱密钥上线（开发环境回退到固定值便于本地调试）
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('生产环境必须配置 SESSION_SECRET 环境变量（openssl rand -hex 32）');
  }
  return new TextEncoder().encode(secret ?? 'dev-secret-do-not-use-in-prod');
}

/** 仅在 Route Handler / Server Action 中调用（写入 cookie） */
export async function setSessionCookie(userId: string): Promise<void> {
  const token = await new SignJWT({ uid: userId })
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
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(COOKIE_NAME);
}

export async function getSessionUserId(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return typeof payload.uid === 'string' ? payload.uid : null;
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<User | null> {
  const uid = await getSessionUserId();
  if (!uid) return null;
  return db.user.findUnique({ where: { id: uid } });
}
