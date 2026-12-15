import { Prisma } from '@prisma/client';

import { hashIdentifier } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError, type ErrorCode } from '@/lib/http/errors';

/**
 * 数据库限流（W11 §3.5）。
 * 用一条 INSERT ... ON CONFLICT ... RETURNING 完成"自增并读取"，
 * 并发请求也能拿到严格递增的计数；先计数后判定，被拒绝的请求同样计入。
 */

export type RateLimitOptions = {
  /** 限流桶：login / upload / generate_minute / generate_day */
  bucket: string;
  /** 原始键（IP 或 visitorId），内部做带密钥哈希 */
  key: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
};

function windowStartOf(nowMs: number, windowSeconds: number): Date {
  const windowMs = windowSeconds * 1000;
  return new Date(Math.floor(nowMs / windowMs) * windowMs);
}

export async function consumeRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  const windowStart = windowStartOf(Date.now(), options.windowSeconds);
  const keyHash = hashIdentifier(`${options.bucket}:${options.key}`);

  const rows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    INSERT INTO rate_limit_counters (id, bucket, key_hash, window_start, count)
    VALUES (gen_random_uuid(), ${options.bucket}, ${keyHash}, ${windowStart}, 1)
    ON CONFLICT (bucket, key_hash, window_start)
    DO UPDATE SET count = rate_limit_counters.count + 1
    RETURNING count
  `);

  const count = Number(rows[0]?.count ?? 0);
  const resetAt = new Date(windowStart.getTime() + options.windowSeconds * 1000);

  return {
    allowed: count <= options.limit,
    limit: options.limit,
    remaining: Math.max(0, options.limit - count),
    resetAt,
  };
}

/** 超限时抛出带 Retry-After 语义的错误码。 */
export async function enforceRateLimit(
  code: ErrorCode,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const result = await consumeRateLimit(options);
  if (!result.allowed) {
    throw new AppError(code, {
      details: {
        bucket: options.bucket,
        limit: options.limit,
        resetAt: result.resetAt.toISOString(),
      },
    });
  }
  return result;
}

/** 清理历史窗口计数（由 cleanup 脚本调用）。 */
export async function purgeRateLimitCounters(olderThanDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const result = await prisma.rateLimitCounter.deleteMany({
    where: { windowStart: { lt: cutoff } },
  });
  return result.count;
}