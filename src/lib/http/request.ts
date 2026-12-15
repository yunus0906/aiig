import type { NextRequest } from 'next/server';

/**
 * 取客户端 IP 用于限流。
 * 优先 X-Real-IP（Nginx 用 $remote_addr 覆盖）；其次取 X-Forwarded-For 的最后一项，
 * 因为反向代理会把真实客户端追加到末尾，而第一项可能被客户端伪造。
 */
export function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last;
  }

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