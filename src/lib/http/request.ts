import type { NextRequest } from 'next/server';

/**
 * 取客户端 IP 用于限流。仅在反向代理已覆盖 X-Forwarded-For 的前提下可信，
 * 部署文档要求 Nginx/CDN 必须重写该头（W18 §9）。
 */
export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  return 'unknown';
}

/** 取 UA，截断到数据库字段长度。 */
export function getUserAgent(request: NextRequest): string | undefined {
  const ua = request.headers.get('user-agent');
  return ua ? ua.slice(0, 255) : undefined;
}

/** 读取 JSON 请求体并限制大小，超限抛错由调用方映射为 413。 */
export async function readJsonBody<T = unknown>(request: NextRequest, maxBytes = 32 * 1024): Promise<T> {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  return JSON.parse(text) as T;
}