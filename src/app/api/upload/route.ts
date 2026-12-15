import { randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';

import { requireVisitorId } from '@/lib/auth/visitor-request';
import { sha256Hex } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { enforceRateLimit } from '@/lib/http/rate-limit';
import { getClientIp } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { createThumbnail, processInputImage } from '@/lib/images/process';
import { validateUpload } from '@/lib/images/validate';
import { getUploadSettings } from '@/lib/settings';
import { getStorage } from '@/lib/storage';
import { inputImageKey, inputThumbKey } from '@/lib/storage/keys';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/**
 * POST /api/upload（multipart/form-data，字段名 file）
 * 流程：访客校验 → 体积预检 → 限流 → 魔数/解码/尺寸校验 → 重编码 → 上传 S3 → 落库
 */
export const POST = withApi('upload', async (request: NextRequest) => {
  const visitorId = await requireVisitorId(request);
  const { maxSizeMb, maxPixels, perHour, retentionDays } = await getUploadSettings();
  const maxBytes = maxSizeMb * 1024 * 1024;

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > maxBytes + MULTIPART_OVERHEAD_BYTES) {
    throw new AppError('UPLOAD_TOO_LARGE', {
      fields: { file: `图片不能超过 ${maxSizeMb} MB` },
    });
  }

  const ip = getClientIp(request);
  await enforceRateLimit('UPLOAD_RATE_LIMITED', {
    bucket: 'upload',
    key: `${visitorId}:${ip}`,
    limit: perHour,
    windowSeconds: 3600,
  });

  const form = await request.formData().catch(() => {
    throw new AppError('VALIDATION_ERROR', {
      message: '请求格式错误，请使用 multipart/form-data 上传',
    });
  });

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new AppError('VALIDATION_ERROR', { fields: { file: '请选择要上传的图片' } });
  }

  if (file.size > maxBytes) {
    throw new AppError('UPLOAD_TOO_LARGE', {
      fields: { file: `图片不能超过 ${maxSizeMb} MB` },
    });
  }

  const raw = Buffer.from(await file.arrayBuffer());
  await validateUpload(raw, { maxBytes, maxPixels });

  const processed = await processInputImage(raw);
  const thumbnail = await createThumbnail(processed.buffer);

  const fileId = randomBytes(12).toString('base64url');
  const storageKey = inputImageKey(visitorId, fileId, processed.ext);
  const thumbKey = inputThumbKey(visitorId, fileId);

  const storage = getStorage();
  let imageStored = false;
  let thumbStored = false;

  try {
    await storage.put({
      key: storageKey,
      body: processed.buffer,
      contentType: processed.mime,
      cacheControl: 'private, no-store',
    });
    imageStored = true;

    await storage.put({
      key: thumbKey,
      body: thumbnail,
      contentType: 'image/webp',
      cacheControl: 'private, no-store',
    });
    thumbStored = true;

    const record = await prisma.uploadedFile.create({
      data: {
        storageKey,
        thumbKey,
        purpose: 'input',
        mimeType: processed.mime,
        sizeBytes: processed.buffer.byteLength,
        width: processed.width,
        height: processed.height,
        sha256: sha256Hex(raw),
        visitorId,
        expiresAt: new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000),
      },
      select: {
        id: true,
        storageKey: true,
        thumbKey: true,
        width: true,
        height: true,
        mimeType: true,
        sizeBytes: true,
      },
    });

    return apiSuccess(
      {
        file: {
          id: record.id,
          key: record.storageKey,
          thumbKey: record.thumbKey,
          width: record.width,
          height: record.height,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    // 数据库写入失败或第二张图写入失败时，清理已写入的对象，避免孤儿文件。
    if (thumbStored) await storage.delete(thumbKey).catch(() => undefined);
    if (imageStored) await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
});