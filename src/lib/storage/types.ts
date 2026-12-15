import type { Readable } from 'node:stream';

/** 存储驱动契约（W04 §3.5）。当前只有 S3 实现，接口预留以便将来替换。 */

export type PutObjectInput = {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
  contentDisposition?: string;
};

export type ObjectInfo = {
  key: string;
  contentType?: string;
  contentLength?: number;
  etag?: string;
  lastModified?: Date;
};

export type GetObjectResult = {
  body: Readable;
  contentType?: string;
  contentLength?: number;
  etag?: string;
  lastModified?: Date;
};

export interface StorageDriver {
  put(input: PutObjectInput): Promise<ObjectInfo>;
  get(key: string): Promise<GetObjectResult | null>;
  head(key: string): Promise<ObjectInfo | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

/** 存储不可用（网络、鉴权、5xx）——对外统一 503，不暴露上游报文。 */
export class StorageUnavailableError extends Error {
  constructor(message = 'storage unavailable', cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'StorageUnavailableError';
  }
}

/** 存储对象不存在（head/get 的 404）。 */
export class StorageObjectNotFoundError extends Error {
  constructor(message = 'storage object not found') {
    super(message);
    this.name = 'StorageObjectNotFoundError';
  }
}