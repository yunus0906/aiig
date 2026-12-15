import type { NextRequest } from 'next/server';

import { verifyVisitorCookie, VISITOR_COOKIE } from '@/lib/auth/visitor';
import { AppError } from '@/lib/http/errors';

/**
 * 从请求中取访客标识（必须是已签名 Cookie 且校验通过）。
 * 所有依赖 visitorId 的写接口都必须经过这里，绝不能相信请求体里的 visitorId。
 */
export async function requireVisitorId(request: NextRequest): Promise<string> {
  const raw = request.cookies.get(VISITOR_COOKIE)?.value;
  const visitorId = await verifyVisitorCookie(raw);
  if (!visitorId) {
    throw new AppError('VISITOR_REQUIRED');
  }
  return visitorId;
}

/** 可选读取：没有或非法时返回 null（用于媒体代理的兼容分支）。 */
export async function optionalVisitorId(request: NextRequest): Promise<string | null> {
  return verifyVisitorCookie(request.cookies.get(VISITOR_COOKIE)?.value);
}