import sharp, { type Metadata } from 'sharp';

import { AppError } from '@/lib/http/errors';
import type { ImageExt } from '@/lib/storage/keys';

/**
 * 上传校验（W04 §3.4）：体积 → 魔数 → 解码 → 尺寸。
 * 只靠扩展名或 Content-Type 判断类型是不安全的，必须以文件头为准。
 */

export const ALLOWED_IMAGE_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

export type AllowedImageMime = keyof typeof ALLOWED_IMAGE_MIME;

export type DetectedImage = {
  mime: AllowedImageMime;
  ext: ImageExt;
};

export type ValidatedImage = DetectedImage & {
  width: number;
  height: number;
};

const MAX_DIMENSION = 10000;

export async function detectImageType(buffer: Buffer): Promise<DetectedImage | null> {
  const { fileTypeFromBuffer } = await import('file-type');
  const detected = await fileTypeFromBuffer(buffer);
  if (!detected) return null;

  const mime = detected.mime;
  if (!(mime in ALLOWED_IMAGE_MIME)) return null;

  const allowedMime = mime as AllowedImageMime;
  return { mime: allowedMime, ext: ALLOWED_IMAGE_MIME[allowedMime] };
}

export async function validateUpload(
  buffer: Buffer,
  limits: { maxBytes: number; maxPixels: number },
): Promise<ValidatedImage> {
  if (buffer.byteLength === 0) {
    throw new AppError('UPLOAD_INVALID_IMAGE', { message: '上传内容为空' });
  }

  if (buffer.byteLength > limits.maxBytes) {
    throw new AppError('UPLOAD_TOO_LARGE', {
      fields: { file: `图片不能超过 ${Math.round(limits.maxBytes / 1024 / 1024)} MB` },
    });
  }

  const detected = await detectImageType(buffer);
  if (!detected) {
    throw new AppError('UPLOAD_INVALID_TYPE', {
      fields: { file: '只支持 JPG、PNG、WebP 图片' },
    });
  }

  // 再做一次双确认：sharp 能解码才算合法图片
  let metadata: Metadata;
  try {
    metadata = await sharp(buffer, { failOn: 'error' }).metadata();
  } catch {
    throw new AppError('UPLOAD_INVALID_IMAGE', {
      fields: { file: '图片已损坏或无法解析' },
    });
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;

  if (width <= 0 || height <= 0) {
    throw new AppError('UPLOAD_INVALID_IMAGE', {
      fields: { file: '图片已损坏或无法解析' },
    });
  }

  if (width * height > limits.maxPixels || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new AppError('UPLOAD_IMAGE_TOO_LARGE', {
      fields: {
        file: `图片分辨率过大（最大 ${Math.round(limits.maxPixels / 1_000_000)} 百万像素、单边 ${MAX_DIMENSION}px）`,
      },
    });
  }

  return { ...detected, width, height };
}