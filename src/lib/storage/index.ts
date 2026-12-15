import { getEnv } from '@/lib/env';

import { createS3DriverFromEnv } from './s3';
import type { StorageDriver } from './types';

/**
 * 存储入口（W04 §3.9）。
 * 固定使用 S3：不提供本地磁盘兜底，避免生产环境两套语义。
 */

const globalForStorage = globalThis as unknown as { __aiigStorage?: StorageDriver };

export function getStorage(): StorageDriver {
  if (!globalForStorage.__aiigStorage) {
    globalForStorage.__aiigStorage = createS3DriverFromEnv();
  }
  return globalForStorage.__aiigStorage;
}

/** 站内统一媒体地址：所有私有图片都经过鉴权代理。 */
export function mediaUrl(key: string): string {
  return `/api/media/${key}`;
}

/**
 * 风格的对外封面地址。
 * 只有配置了 CDN（且 bucket 允许匿名读）时才返回绝对地址，否则仍走鉴权代理。
 */
export function styleCoverUrl(key: string): string {
  const base = getEnv().STORAGE_PUBLIC_BASE_URL;
  if (base) {
    return `${base.replace(/\/$/, '')}/${key}`;
  }
  return mediaUrl(key);
}

export * from './types';
export * from './keys';