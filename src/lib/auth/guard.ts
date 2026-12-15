import { redirect } from 'next/navigation';
import type { AdminUser } from '@prisma/client';
import type { NextRequest } from 'next/server';

import { AppError } from '@/lib/http/errors';

import {
  findSessionAdmin,
  readSessionTokenFromCookies,
  readSessionTokenFromRequest,
} from './session';

/**
 * 服务端鉴权（W03 §3.3）。
 * 布局与页面必须调用 `requireAdminPage()`；API 必须调用 `requireAdminRequest()`。
 * proxy 里的 cookie 检查只是体验优化，不作为安全边界。
 */

export async function getCurrentAdmin(): Promise<AdminUser | null> {
  const token = await readSessionTokenFromCookies();
  if (!token) return null;
  return findSessionAdmin(token);
}

export async function requireAdminPage(): Promise<AdminUser> {
  const admin = await getCurrentAdmin();
  if (!admin) {
    redirect('/admin/login');
  }
  return admin;
}

export async function requireAdminRequest(request: NextRequest): Promise<AdminUser> {
  const token = readSessionTokenFromRequest(request);
  if (!token) throw new AppError('UNAUTHORIZED');

  const admin = await findSessionAdmin(token);
  if (!admin) throw new AppError('UNAUTHORIZED');
  return admin;
}