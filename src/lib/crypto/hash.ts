import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { getEnv } from '@/lib/env';

/** 纯 SHA-256（用于令牌摘要等不需要密钥的场景）。 */
export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * 带密钥的标识哈希：IP、访客 ID 等间接标识统一用它落库，
 * 避免明文存储，也避免裸 SHA-256 被彩虹表反查。
 */
export function hashIdentifier(value: string): string {
  return createHmac('sha256', getEnv().APP_SECRET).update(value).digest('hex');
}

/** 定长时间字符串比较。 */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}