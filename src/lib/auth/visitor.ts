import { getEnv } from '@/lib/env';

/**
 * 访客 Cookie（W03 §3.6）。
 * 值格式 `v1.{uuid}.{hmacBase64Url}`，HMAC 用 Web Crypto 实现，
 * 因此 proxy（Edge/Node）与路由处理器可以共用同一份代码。
 */

export const VISITOR_COOKIE = 'aiig_vid';
export const VISITOR_MAX_AGE_SECONDS = 180 * 24 * 60 * 60; // 180 天
const VERSION = 'v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmacSha256(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getEnv().APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** 生成签名后的访客 Cookie 值。 */
export async function signVisitorId(visitorId: string): Promise<string> {
  const signature = await hmacSha256(`${VERSION}.${visitorId}`);
  return `${VERSION}.${visitorId}.${signature}`;
}

/** 校验访客 Cookie，返回 visitorId；非法返回 null。 */
export async function verifyVisitorCookie(value: string | undefined | null): Promise<string | null> {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;

  const [version, visitorId, signature] = parts;
  if (version !== VERSION || !visitorId || !signature) return null;
  if (!UUID_PATTERN.test(visitorId)) return null;

  const expected = await hmacSha256(`${VERSION}.${visitorId}`);
  return timingSafeEqual(signature, expected) ? visitorId : null;
}

/** 从请求 Cookie 中解析已签名的访客标识（仅校验，不签发）。 */
export async function readVisitorIdFromCookieHeader(
  cookieHeader: string | null,
): Promise<string | null> {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === VISITOR_COOKIE) {
      return verifyVisitorCookie(rest.join('='));
    }
  }
  return null;
}

/** 访客 Cookie 的标准属性。 */
export const visitorCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: VISITOR_MAX_AGE_SECONDS,
};