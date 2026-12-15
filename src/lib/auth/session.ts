import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextRequest, NextResponse } from 'next/server';
import type { AdminUser } from '@prisma/client';

import { prisma } from '@/lib/db';
import { getEnv } from '@/lib/env';

/**
 * 管理员会话（W03 §3.3）。
 * Cookie 只保存随机令牌，数据库只保存令牌的 SHA-256；
 * 即使数据库泄露也无法直接冒用会话。
 */

export const ADMIN_SESSION_COOKIE = 'aiig_admin_session';

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type SessionMeta = {
  ipHash?: string;
  userAgent?: string;
};

export type CreatedSession = {
  token: string;
  expiresAt: Date;
  maxAgeSeconds: number;
};

export async function createSession(
  adminUserId: string,
  meta: SessionMeta = {},
): Promise<CreatedSession> {
  const token = randomBytes(32).toString('base64url');
  const maxAgeSeconds = getEnv().SESSION_TTL_HOURS * 3600;
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);

  await prisma.adminSession.create({
    data: {
      adminUserId,
      tokenHash: hashSessionToken(token),
      expiresAt,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent?.slice(0, 255),
    },
  });

  return { token, expiresAt, maxAgeSeconds };
}

/** 查询令牌对应的管理员；过期会话顺手删除。 */
export async function findSessionAdmin(token: string): Promise<AdminUser | null> {
  const tokenHash = hashSessionToken(token);
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash },
    include: { adminUser: true },
  });

  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.adminSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  // 低频刷新 lastUsedAt，避免每个请求都写库
  const lastUsed = session.lastUsedAt?.getTime() ?? 0;
  if (Date.now() - lastUsed > 5 * 60 * 1000) {
    await prisma.adminSession
      .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
  }

  return session.adminUser;
}

export async function destroySessionByToken(token: string): Promise<void> {
  await prisma.adminSession
    .deleteMany({ where: { tokenHash: hashSessionToken(token) } })
    .catch(() => undefined);
}

export async function destroyAllSessions(adminUserId: string): Promise<number> {
  const result = await prisma.adminSession.deleteMany({ where: { adminUserId } });
  return result.count;
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export function applySessionCookie(
  response: NextResponse,
  token: string,
  maxAgeSeconds: number,
): void {
  response.cookies.set(ADMIN_SESSION_COOKIE, token, sessionCookieOptions(maxAgeSeconds));
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(ADMIN_SESSION_COOKIE, '', {
    ...sessionCookieOptions(0),
    maxAge: 0,
  });
}

/** 从请求中读取令牌（路由处理器使用）。 */
export function readSessionTokenFromRequest(request: NextRequest): string | null {
  return request.cookies.get(ADMIN_SESSION_COOKIE)?.value ?? null;
}

/** 从 cookies() 读取令牌（Server Component 使用）。 */
export async function readSessionTokenFromCookies(): Promise<string | null> {
  const store = await cookies();
  return store.get(ADMIN_SESSION_COOKIE)?.value ?? null;
}

/** 清理过期会话，登录成功时顺带执行。 */
export async function cleanupExpiredSessions(): Promise<void> {
  await prisma.adminSession
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(() => undefined);
}