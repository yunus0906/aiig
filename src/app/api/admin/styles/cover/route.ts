import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { hashIdentifier, sha256Hex } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { getClientIp } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { processStyleCover, processStyleCoverThumb } from '@/lib/images/process';
import { validateUpload } from '@/lib/images/validate';
import { getUploadSettings } from '@/lib/settings';
import { getStorage, styleCoverKey, styleCoverThumbKey } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/**
 * POST /api/admin/styles/cover —— 封面上传（multipart，字段名 file）。
 * 服务端统一裁切为 3:4（900×1200），并生成 480×640 缩略图（W09 §3）。
 */
export const POST = withApi('admin/styles:cover', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);
  const { maxSizeMb, maxPixels, retentionDays } = await getUploadSettings();
  const maxBytes = maxSizeMb * 1024 * 1024;

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > maxBytes + MULTIPART_OVERHEAD_BYTES) {
    throw new AppError('UPLOAD_TOO_LARGE', {
      fields: { file: `图片不能超过 ${maxSizeMb} MB` },
    });
  }

  const form = await request.formData().catch(() => {
    throw new AppError('VALIDATION_ERROR', {
      message: '请求格式错误，请使用 multipart/form-data 上传',
    });
  });

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new AppError('VALIDATION_ERROR', { fields: { file: '请选择封面图片' } });
  }

  if (file.size > maxBytes) {
    throw new AppError('UPLOAD_TOO_LARGE', {
      fields: { file: `图片不能超过 ${maxSizeMb} MB` },
    });
  }

  const raw = Buffer.from(await file.arrayBuffer());
  await validateUpload(raw, { maxBytes, maxPixels });

  const [cover, thumb] = await Promise.all([
    processStyleCover(raw),
    processStyleCoverThumb(raw),
  ]);

  const assetId = randomUUID();
  const storageKey = styleCoverKey(assetId);
  const thumbKey = styleCoverThumbKey(assetId);

  const storage = getStorage();
  let coverStored = false;
  let thumbStored = false;

  try {
    await storage.put({
      key: storageKey,
      body: cover.buffer,
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    coverStored = true;

    await storage.put({
      key: thumbKey,
      body: thumb,
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    thumbStored = true;

    const record = await prisma.uploadedFile.create({
      data: {
        storageKey,
        thumbKey,
        purpose: 'style_cover',
        mimeType: 'image/webp',
        sizeBytes: cover.buffer.byteLength,
        width: cover.width,
        height: cover.height,
        sha256: sha256Hex(raw),
        createdByAdminId: admin.id,
        expiresAt: new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000),
      },
      select: { id: true, storageKey: true, thumbKey: true, width: true, height: true },
    });

    await writeAuditLog({
      adminUserId: admin.id,
      action: 'style.cover_upload',
      targetType: 'uploaded_file',
      targetId: record.id,
      meta: { storageKey: record.storageKey, width: record.width, height: record.height },
      ipHash: hashIdentifier(getClientIp(request)),
    });

    return apiSuccess(
      {
        file: {
          id: record.id,
          key: record.storageKey,
          thumbKey: record.thumbKey,
          width: record.width,
          height: record.height,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (thumbStored) await storage.delete(thumbKey).catch(() => undefined);
    if (coverStored) await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
});