import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { writeAuditLog } from '@/lib/audit';
import { burnPasswordTime, verifyPassword } from '@/lib/auth/password';
import {
  cleanupExpiredSessions,
  createSession,
  sessionCookieOptions,
  ADMIN_SESSION_COOKIE,
} from '@/lib/auth/session';
import { hashIdentifier } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { enforceRateLimit, resetRateLimit } from '@/lib/http/rate-limit';
import { getClientIp, getUserAgent, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名').max(64, '用户名过长'),
  password: z.string().min(1, '请输入密码').max(200, '密码过长'),
});

/**
 * POST /api/admin/login
 * 失败一律返回 LOGIN_FAILED，不区分"用户名不存在"与"密码错误"。
 */
export const POST = withApi('admin/login', async (request: NextRequest) => {
  const body = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  const { username, password } = parsed.data;
  const ip = getClientIp(request);
  const loginKey = `${ip}:${username}`;

  await enforceRateLimit('LOGIN_RATE_LIMITED', {
    bucket: 'login',
    key: loginKey,
    limit: 5,
    windowSeconds: 15 * 60,
  });

  const admin = await prisma.adminUser.findUnique({ where: { username } });

  if (!admin) {
    await burnPasswordTime(password);
    await writeAuditLog({
      action: 'admin.login_failed',
      meta: { username },
      ipHash: hashIdentifier(ip),
    });
    throw new AppError('LOGIN_FAILED');
  }

  const valid = await verifyPassword(admin.passwordHash, password);
  if (!valid) {
    await writeAuditLog({
      adminUserId: admin.id,
      action: 'admin.login_failed',
      ipHash: hashIdentifier(ip),
    });
    throw new AppError('LOGIN_FAILED');
  }

  const session = await createSession(admin.id, {
    ipHash: hashIdentifier(ip),
    userAgent: getUserAgent(request),
  });

  await resetRateLimit('login', loginKey);

  const cookieStore = await cookies();
  cookieStore.set(
    ADMIN_SESSION_COOKIE,
    session.token,
    sessionCookieOptions(session.maxAgeSeconds),
  );

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'admin.login',
    targetType: 'admin_user',
    targetId: admin.id,
    ipHash: hashIdentifier(ip),
  });

  void cleanupExpiredSessions();

  return apiSuccess({ admin: { id: admin.id, username: admin.username } });
});