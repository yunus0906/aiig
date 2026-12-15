import type { NextRequest } from 'next/server';

import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/http/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * 同源校验（W03 §3.4 / W18）：所有非安全方法都要求 Origin 或 Referer 与 APP_URL 同源。
 * 这是纵深防御的一层，不替代 CSRF Token 语义（V1 使用 SameSite=Lax + 同源校验的组合）。
 */
export function assertSameOrigin(request: NextRequest): void {
  const method = request.method.toUpperCase();
  if (SAFE_METHODS.has(method)) return;

  const appOrigin = new URL(getEnv().APP_URL).origin;
  const origin = request.headers.get('origin');

  if (origin) {
    if (origin === appOrigin) return;
    throw new AppError('CSRF_FAILED');
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      if (new URL(referer).origin === appOrigin) return;
    } catch {
      // 非法 Referer 按下一条规则拒绝
    }
  }

  throw new AppError('CSRF_FAILED');
}