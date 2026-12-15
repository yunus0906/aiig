import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';

import {
  StorageObjectNotFoundError,
  StorageUnavailableError,
  type GetObjectResult,
  type ObjectInfo,
  type PutObjectInput,
  type StorageDriver,
} from './types';

/**
 * S3 兼容存储驱动（W04 §3.7）。
 *
 * 兼容性说明：部分 S3 网关（如本项目使用的 s3.rfs.nofuzz.cn）对 HEAD 与 Range GET
 * 返回 403/签名错误。因此 head() 先尝试 HEADObject，遇到不支持的情况自动降级为
 * ListObjectsV2 精确匹配，只取 Size/ETag/LastModified；Content-Type 由 key 后缀推导。
 */

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  return (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
}

function nameOf(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  return (error as { name?: string }).name;
}

function isNotFoundError(error: unknown): boolean {
  const name = nameOf(error);
  return (
    name === 'NoSuchKey' ||
    name === 'NotFound' ||
    (name === 'UnknownError' && statusOf(error) === 404) ||
    statusOf(error) === 404
  );
}

/** HEAD 不被网关支持时（403/405/501 或网关返回的 UnknownError）降级，不视为致命错误。 */
function isHeadUnsupported(error: unknown): boolean {
  const status = statusOf(error);
  if (status === 403 || status === 405 || status === 501) return true;
  // 某些 S3 网关对 HEAD 返回无法反序列化的错误，SDK 归一为 UnknownError
  return nameOf(error) === 'UnknownError';
}

export class S3StorageDriver implements StorageDriver {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly timeoutMs: number;
  private headSupported: boolean | null = null;

  constructor(options: {
    bucket: string;
    endpoint: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
    timeoutMs: number;
  }) {
    this.bucket = options.bucket;
    this.timeoutMs = options.timeoutMs;
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: options.forcePathStyle,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
      // 部分兼容实现不支持新版默认的 CRC 校验头，按需计算避免 400
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  private signal(): AbortSignal {
    return AbortSignal.timeout(this.timeoutMs);
  }

  async put(input: PutObjectInput): Promise<ObjectInfo> {
    try {
      const result = await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.key,
          Body: input.body,
          ContentType: input.contentType,
          CacheControl: input.cacheControl,
          ContentDisposition: input.contentDisposition,
        }),
        { abortSignal: this.signal() },
      );

      return {
        key: input.key,
        contentType: input.contentType,
        contentLength: input.body.byteLength,
        etag: result.ETag,
      };
    } catch (error) {
      logger.error({ err: error, key: input.key }, 's3 put failed');
      throw new StorageUnavailableError('s3 put failed', error);
    }
  }

  async get(key: string): Promise<GetObjectResult | null> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: this.signal() },
      );

      if (!result.Body) {
        throw new StorageUnavailableError('s3 get returned empty body');
      }

      return {
        body: result.Body as GetObjectResult['body'],
        contentType: result.ContentType,
        contentLength: result.ContentLength,
        etag: result.ETag,
        lastModified: result.LastModified,
      };
    } catch (error) {
      if (isNotFoundError(error)) return null;
      logger.error({ err: error, key }, 's3 get failed');
      throw new StorageUnavailableError('s3 get failed', error);
    }
  }

  async head(key: string): Promise<ObjectInfo | null> {
    if (this.headSupported !== false) {
      try {
        const result = await this.client.send(
          new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
          { abortSignal: this.signal() },
        );
        this.headSupported = true;

        return {
          key,
          contentType: result.ContentType,
          contentLength: result.ContentLength,
          etag: result.ETag,
          lastModified: result.LastModified,
        };
      } catch (error) {
        if (isNotFoundError(error)) {
          this.headSupported = true;
          return null;
        }
        if (!isHeadUnsupported(error)) {
          logger.error({ err: error, key }, 's3 head failed');
          throw new StorageUnavailableError('s3 head failed', error);
        }
        this.headSupported = false;
        logger.warn({ key }, 's3 gateway does not support HEAD, falling back to LIST');
      }
    }

    return this.listHead(key);
  }

  /** 降级实现：用 LIST 精确匹配得到 Size/ETag/LastModified。 */
  private async listHead(key: string): Promise<ObjectInfo | null> {
    try {
      const result = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: key, MaxKeys: 10 }),
        { abortSignal: this.signal() },
      );

      const match = result.Contents?.find((item) => item.Key === key);
      if (!match) return null;

      return {
        key,
        contentLength: match.Size,
        etag: match.ETag,
        lastModified: match.LastModified,
      };
    } catch (error) {
      logger.error({ err: error, key }, 's3 list failed');
      throw new StorageUnavailableError('s3 list failed', error);
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }), {
        abortSignal: this.signal(),
      });
    } catch (error) {
      if (isNotFoundError(error)) return;
      logger.error({ err: error, key }, 's3 delete failed');
      throw new StorageUnavailableError('s3 delete failed', error);
    }
  }

  async exists(key: string): Promise<boolean> {
    const info = await this.head(key);
    return info !== null;
  }
}

export function createS3DriverFromEnv(): S3StorageDriver {
  const env = getEnv();
  return new S3StorageDriver({
    bucket: env.STORAGE_BUCKET,
    endpoint: env.STORAGE_ENDPOINT,
    region: env.STORAGE_REGION,
    accessKeyId: env.STORAGE_ACCESS_KEY,
    secretAccessKey: env.STORAGE_SECRET_KEY,
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
    timeoutMs: env.STORAGE_TIMEOUT_MS,
  });
}

export { StorageObjectNotFoundError };