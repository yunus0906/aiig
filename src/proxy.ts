import { NextResponse, type NextRequest } from 'next/server';

import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session';
import {
  VISITOR_COOKIE,
  signVisitorId,
  verifyVisitorCookie,
  visitorCookieOptions,
} from '@/lib/auth/visitor';

/**
 * 请求前置处理（Next 16 的 proxy，等价于旧版 middleware）。
 *
 * 1. 后台页面未登录（无会话 Cookie）直接跳登录页——只是体验优化，不作为安全边界，
 *    真正的鉴权在布局与 Route Handler 里。
 * 2. 其余页面与需要访客身份的路由，缺失或非法访客 Cookie 时补发一个新的。
 *
 * 注意：proxy 不访问数据库（Prisma 不能在 Edge 运行），也不做 CSRF 判定。
 */

const PUBLIC_PATHS = new Set([
  '/api/config/public',
  '/api/styles',
  '/api/health',
  '/robots.txt',
  '/sitemap.xml',
]);

const PUBLIC_PREFIXES = ['/api/media/'];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export default async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const hasSession = Boolean(request.cookies.get(ADMIN_SESSION_COOKIE)?.value);

    if (pathname === '/admin/login') {
      return NextResponse.next();
    }

    if (!hasSession) {
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('next', `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }

    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const visitorId = await verifyVisitorCookie(request.cookies.get(VISITOR_COOKIE)?.value);
  if (visitorId) {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  response.cookies.set(
    VISITOR_COOKIE,
    await signVisitorId(crypto.randomUUID()),
    visitorCookieOptions,
  );
  return response;
}

export const config = {
  // 跳过静态资源与带扩展名的文件；媒体代理不需要访客 Cookie
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};