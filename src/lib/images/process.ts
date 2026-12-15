import sharp from 'sharp';

import type { ImageExt } from '@/lib/storage/keys';

/**
 * 图片重编码（W04 §3.4 / §3.8）。
 * 统一转 WebP：去 EXIF（含 GPS）、去元数据、可控画质，避免把用户原图的隐私信息带上 CDN。
 */

const MAX_LONG_EDGE = 2048;

export type ProcessedImage = {
  buffer: Buffer;
  mime: 'image/webp';
  ext: ImageExt;
  width: number;
  height: number;
};

function normalize(buffer: Buffer) {
  // rotate() 不带参数：按 EXIF Orientation 自动摆正，并在输出时清除 EXIF
  return sharp(buffer, { failOn: 'error' }).rotate();
}

/** 输入图：长边不超过 2048，不放大，输出 WebP。 */
export async function processInputImage(buffer: Buffer): Promise<ProcessedImage> {
  const { data, info } = await normalize(buffer)
    .resize({
      width: MAX_LONG_EDGE,
      height: MAX_LONG_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 90, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  return { buffer: data, mime: 'image/webp', ext: 'webp', width: info.width, height: info.height };
}

/** 列表缩略图：宽 480，保持比例。 */
export async function createThumbnail(buffer: Buffer, width = 480): Promise<Buffer> {
  return normalize(buffer)
    .resize({ width, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 75, effort: 4 })
    .toBuffer();
}

/** 风格封面：3:4 竖版 900×1200（cover 裁切，居中）。 */
export async function processStyleCover(
  buffer: Buffer,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const { data, info } = await normalize(buffer)
    .resize({ width: 900, height: 1200, fit: 'cover', position: 'centre' })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  return { buffer: data, width: info.width, height: info.height };
}

/** 风格封面缩略图：3:4 竖版 480×640。 */
export async function processStyleCoverThumb(buffer: Buffer): Promise<Buffer> {
  return normalize(buffer)
    .resize({ width: 480, height: 640, fit: 'cover', position: 'centre' })
    .webp({ quality: 75, effort: 4 })
    .toBuffer();
}

/** 生成结果图：只做格式统一与方向校正，不改变尺寸。 */
export async function processOutputImage(buffer: Buffer): Promise<ProcessedImage> {
  const { data, info } = await normalize(buffer)
    .webp({ quality: 92, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  return { buffer: data, mime: 'image/webp', ext: 'webp', width: info.width, height: info.height };
}