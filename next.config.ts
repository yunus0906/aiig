import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

let storageOrigin: string | null = null;
if (process.env.STORAGE_PUBLIC_BASE_URL) {
  try {
    storageOrigin = new URL(process.env.STORAGE_PUBLIC_BASE_URL).origin;
  } catch {
    storageOrigin = null;
  }
}

/**
 * 安全响应头（W18）。开发环境放开 'unsafe-eval' 与 ws: 以支持 Turbopack HMR。
 * 生产环境不引入任何外部脚本域，接入 CDN 时只在 img-src 追加具体域名。
 */
const csp = [
  "default-src 'self'",
  isProd ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${storageOrigin ? ` ${storageOrigin}` : ''}`,
  "font-src 'self' data:",
  isProd ? "connect-src 'self'" : "connect-src 'self' ws: wss:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

if (isProd) {
  securityHeaders.push({
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  });
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 原生模块与 Prisma Client 不参与打包，避免被 bundler 破坏
  serverExternalPackages: ['sharp', '@node-rs/argon2', '@prisma/client', '.prisma/client'],
  images: {
    // 站内图片统一走 /api/media，不配置远端域名
    remotePatterns: [],
    // 尺寸由业务层生成，禁用 Next 的二次优化（私有图必须走鉴权代理）
    unoptimized: true,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;